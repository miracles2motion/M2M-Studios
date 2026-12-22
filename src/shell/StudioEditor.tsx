import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bot,
  Camera,
  Command,
  Download,
  Film,
  FolderOpen,
  Image as ImageIcon,
  KeyRound,
  LayoutGrid,
  Layers,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  Link2,
  Unlink2,
  Minus,
  Moon,
  Palette,
  Plus,
  Redo2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Undo2,
  Users,
  Volume2,
  Bone,
  X,
} from 'lucide-react';
import { ComponentPalette } from '../inspector/ComponentPalette';
import { PlaceholdersPanel } from '../inspector/PlaceholdersPanel';
import { ProjectAssetsPanel } from '../inspector/ProjectAssetsPanel';
import { CharactersPanel } from '../inspector/CharactersPanel';
import { InspectorPanel } from '../inspector/InspectorPanel';
import { AgentRailPanel, BuildDriverHost } from '../rail/AgentRailPanel';
import { StageViewport } from '../stage/StageViewport';
import { bindApplyVectorCommand, bindCreativeBriefDraft, bindRepairMotionDoc, bindTasteSkillRegistry, useStudioStore } from '../store/studioStore';
import { repairMotionDoc } from '../ops/autoRepair';
import { draftCreativeBrief } from '../ai/creativeBrief';
import { applyVectorCommand } from '../vector/vectorCommands';
import { TimelineDock } from '../timeline/TimelineDock';
import { M2M_ENGINE_VERSION, M2M_VERSION_TOOLTIP } from '../version';
import { SHEET_PEEK_PX, clampSheetHeight, nearestSheetSnap, sheetSnapHeightPx } from './sheetSnap';
import { triggerCommandPaletteOpen } from './CommandPaletteModal';
import { createShareLink } from '../persist/shareService';
import { ShareModal } from './ShareModal';
import { AppToastHost, showAppToast } from './appToast';
import { BrandLogo } from './LlmGuideModal';
import { ProviderSettingsModal } from './ProviderSettingsModal';
import { InEditorSkillPicker } from '../marketplace/InEditorSkillPicker';
import { applySkillBeatDefaults, getSkillById } from '../marketplace/tasteSkillsRegistry';
import { StudioModeSwitch, writeStoredStudioMode, resolveOpenStudioMode, type StudioMode } from './StudioModeSwitch';
import { BuildBottomBar } from './BuildBottomBar';
import { canEnterBuild } from '../ai/implementationPlan';
import { canEnterEditor } from '../store/studioStore';

const ExportFlightModal = lazy(() =>
  import('./ExportFlightModal').then((m) => ({ default: m.ExportFlightModal }))
);
const StoryboardModal = lazy(() =>
  import('./StoryboardModal').then((m) => ({ default: m.StoryboardModal }))
);

export type StudioViewportMode =
  | 'desktop'
  | 'desktopPortraitPhone'
  | 'compactLandscape'
  | 'mobilePortrait';

/**
 * Classifies viewport geometry into 4 tailored Studio layouts:
 *  - `compactLandscape`: Small phones rotated sideways (`height <= 540 && width > height`, e.g. 844x390, 915x412, 980x440)
 *  - `desktopPortraitPhone`: Android/Mobile "Desktop site" in portrait (`900 <= width <= 1080` and tall `height / width >= 1.55`, e.g. 980x2050)
 *    Note: Tablets in portrait (iPad 768x1024, 820x1180, 1024x1366) have `height / width <= 1.44`, so tablets stay untouched!
 *  - `desktop`: Standard tablets, laptops & desktop monitors (`width >= 900`)
 *  - `mobilePortrait`: Standard portrait phones (`width < 900`) — untouched!
 */
export function resolveStudioViewportMode(width: number, height: number): StudioViewportMode {
  if (height <= 540 && width > height) {
    return 'compactLandscape';
  }
  if (width >= 900 && width <= 1080 && height / Math.max(1, width) >= 1.55) {
    return 'desktopPortraitPhone';
  }
  if (width >= 900) {
    return 'desktop';
  }
  return 'mobilePortrait';
}

function useStudioViewportMode(): StudioViewportMode {
  const [mode, setMode] = useState<StudioViewportMode>(() =>
    typeof window !== 'undefined'
      ? resolveStudioViewportMode(window.innerWidth, window.innerHeight)
      : 'desktop'
  );
  useEffect(() => {
    const onResize = () => {
      setMode(resolveStudioViewportMode(window.innerWidth, window.innerHeight));
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  return mode;
}

export const PRO_MODE_STORAGE_KEY = 'm2m:studio-pro-mode';

export function readStoredProMode(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(PRO_MODE_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function writeStoredProMode(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PRO_MODE_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage quota / private-mode errors
  }
}

export const StudioEditor: React.FC = () => {
  // v0.14.0 (G1): bind the paper-backed vector runtime for executeVectorCommand.
  bindApplyVectorCommand(applyVectorCommand);
  // v0.14.0 (G1): bind the taste-skill registry (data + beat defaults).
  bindTasteSkillRegistry({ getSkillById, applySkillBeatDefaults });
  // v0.14.0 (G1): bind creative brief drafting (designDealers/copyLint data).
  bindCreativeBriefDraft(draftCreativeBrief);
  // v0.14.0 (G1): bind QA repair (autoRepair → layoutGuard/highlightFit).
  bindRepairMotionDoc(repairMotionDoc);
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const viewportMode = useStudioViewportMode();
  const [layersDrawerOpen, setLayersDrawerOpen] = useState(false);
  const [studioShareState, setStudioShareState] = useState<{ title: string; url: string; modeLabel: string } | null>(null);
  const [isCreatingShare, setIsCreatingShare] = useState(false);
  const [expandedLayerId, setExpandedLayerId] = useState<string | null>(null);
  const [draggedLayerId, setDraggedLayerId] = useState<string | null>(null);
  // Layout B overlay drawer: live drag height (px) while the owner drags the
  // handle; null when settled on a snap point. The canvas never resizes.
  const [sheetDragHeight, setSheetDragHeight] = useState<number | null>(null);
  const sheetWrapRef = useRef<HTMLDivElement | null>(null);
  const sheetDragRef = useRef<{ startY: number; startHeight: number; wrapH: number; moved: boolean } | null>(null);
  const sheetDragMovedRef = useRef(false);
  useEffect(() => { const openLayers = () => setLayersDrawerOpen(true); window.addEventListener('m2m:open-layers', openLayers); return () => window.removeEventListener('m2m:open-layers', openLayers); }, []);

  const theme = useStudioStore((s) => s.theme);
  const toggleTheme = useStudioStore((s) => s.toggleTheme);
  const activeProject = useStudioStore((s) => s.activeProject);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const openProject = useStudioStore((s) => s.openProject);
  const createBlankProject = useStudioStore((s) => s.createBlankProject);
  const undoStack = useStudioStore((s) => s.undoStack);
  const redoStack = useStudioStore((s) => s.redoStack);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const togglePlaying = useStudioStore((s) => s.togglePlaying);
  const deleteSelectedLayerStore = useStudioStore((s) => s.deleteSelectedLayer);
  const selectedLayerId = useStudioStore((s) => s.selectedLayerId);
  const selectedLayerIds = useStudioStore((s) => s.selectedLayerIds);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const selectLayerStore = useStudioStore((s) => s.selectLayer);
  const isMultiSelectMode = useStudioStore((s) => s.isMultiSelectMode);
  const setMultiSelectModeStore = useStudioStore((s) => s.setMultiSelectMode);
  const groupSelectedLayers = useStudioStore((s) => s.groupSelectedLayers);
  const ungroupSelectedLayers = useStudioStore((s) => s.ungroupSelectedLayers);
  const closeLayersDrawer = () => { setLayersDrawerOpen(false); setMultiSelectMode(false); setDraggedLayerId(null); };
  const reorderSelectedLayer = useStudioStore((s) => s.reorderSelectedLayer);
  const reorderLayerToIndex = useStudioStore((s) => s.reorderLayerToIndex);
  const duplicateSelectedLayer = useStudioStore((s) => s.duplicateSelectedLayer);
  const editingLayerId = useStudioStore((s) => s.editingLayerId);
  const qaReport = useStudioStore((s) => s.qaReport);
  const byok = useStudioStore((s) => s.byok);
  const setProviderModalOpen = useStudioStore((s) => s.setProviderModalOpen);
  const setExportModalOpen = useStudioStore((s) => s.setExportModalOpen);
  const isExportModalOpen = useStudioStore((s) => s.isExportModalOpen);
  // Phase 3 editor lock reads live activity (building→paused unlocks Editor).
  const agentActivity = useStudioStore((s) => s.agentActivity);

  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [timelineCollapsed, setTimelineCollapsed] = useState(false);
  const [proMode, setProMode] = useState<boolean>(() => readStoredProMode());
  // Three-mode shell: Plan (default, whole-page chat) / Build (canvas+chat) / Editor (full desk).
  const [studioMode, setStudioMode] = useState<StudioMode>('plan'); // new projects always open in Plan/chat
  // Build is watch-only: canvas edit entry points owned by this shell no-op
  // in Build. (Store actions themselves are untouched — the agent still uses
  // them internally; the Phase 3 driver is a store consumer, not this shell.)
  const selectLayer: typeof selectLayerStore = (layerId, opts) => { if (studioMode !== 'build') selectLayerStore(layerId, opts); };
  const deleteSelectedLayer: () => void = () => { if (studioMode !== 'build') deleteSelectedLayerStore(); };
  const setMultiSelectMode: typeof setMultiSelectModeStore = (enabled) => { if (studioMode !== 'build') setMultiSelectModeStore(enabled); };
  // Phase 2 build lock: Build opens only for a real plan (canEnterBuild).
  const buildLocked = !canEnterBuild(activeProject?.implementationPlan ?? null);
  // Phase 3 editor lock: the Editor is locked while a build is actively
  // running. Plan switching is never blocked by either lock.
  const editorLocked = !canEnterEditor(activeProject?.implementationPlan, agentActivity);
  const lockedModes: StudioMode[] = [...(buildLocked ? ['build' as const] : []), ...(editorLocked ? ['editor' as const] : [])];
  const lockedTitles = {
    ...(buildLocked ? { build: 'Build unlocks once a plan is ready — draft one in Plan mode first.' } : {}),
    ...(editorLocked ? { editor: 'Pause the agent first to enter Editor.' } : {}),
  };
  // While a build is actively running, leaving the film is blocked too.
  const projectSwitchLocked = editorLocked;
  const changeStudioMode = (m: StudioMode) => {
    const st = useStudioStore.getState();
    if (m === 'build' && !canEnterBuild(st.activeProject?.implementationPlan ?? null)) return;
    if (m === 'editor' && !canEnterEditor(st.activeProject?.implementationPlan, st.agentActivity)) return;
    setStudioMode(m); writeStoredStudioMode(m); if (m === 'editor') setProMode(true);
    // Persist per project so reopening this film returns to the same mode.
    // Persist-only: the shell already switched, so no UI request is raised.
    st.setProjectStudioMode?.(m);
  };
  // Phase 3: consume transient mode requests raised via setProjectStudioMode
  // (rail/bottom-bar initiators). Guarded exactly like manual switching;
  // cleared after applying (or refusing) so the load path never fights it.
  const studioModeRequest = useStudioStore((s) => s.studioModeRequest);
  useEffect(() => {
    if (studioModeRequest == null) return;
    if (studioModeRequest === studioMode) { useStudioStore.getState().setStudioModeRequest(null); return; }
    const st = useStudioStore.getState();
    if (studioModeRequest === 'build' && !canEnterBuild(st.activeProject?.implementationPlan ?? null)) { st.setStudioModeRequest(null); return; }
    if (studioModeRequest === 'editor' && !canEnterEditor(st.activeProject?.implementationPlan, st.agentActivity)) { st.setStudioModeRequest(null); return; }
    setStudioMode(studioModeRequest); writeStoredStudioMode(studioModeRequest);
    if (studioModeRequest === 'editor') setProMode(true);
    st.setStudioModeRequest(null);
  }, [studioModeRequest, studioMode]);
  const [skillPickerOpen, setSkillPickerOpen] = useState(false);
  const [storyboardOpen, setStoryboardOpen] = useState(false);

  useEffect(() => {
    const openPicker = () => setSkillPickerOpen(true);
    window.addEventListener('m2m:open-skill-picker', openPicker);
    return () => window.removeEventListener('m2m:open-skill-picker', openPicker);
  }, []);

  const desktopLeftTab = useStudioStore((s) => s.desktopLeftTab);
  const setDesktopLeftTab = useStudioStore((s) => s.setDesktopLeftTab);
  const mobileActiveTab = useStudioStore((s) => s.mobileActiveTab);
  const setMobileTab = useStudioStore((s) => s.setMobileTab);
  const mobileSheetSnap = useStudioStore((s) => s.mobileSheetSnap);
  const setMobileSheetSnap = useStudioStore((s) => s.setMobileSheetSnap);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (id) {
        const ok = await openProject(id);
        if (!cancelled) {
          const proj = useStudioStore.getState().activeProject;
          if (proj) {
                        const initial = resolveOpenStudioMode(proj);
            // Phase 2 build lock + Phase 3 stale-build rule: a locked build,
            // or a persisted 'build' over a paused plan (never resume
            // silently), falls back to Plan.
            const planStatus = proj.implementationPlan?.status;
            setStudioMode(initial === 'build' && (!canEnterBuild(proj.implementationPlan ?? null) || planStatus === 'paused') ? 'plan' : initial);
          }
        }
        if (!ok && !cancelled) {
          const still = useStudioStore.getState().activeProject;
          // Phase 3 project-switch block: a refused open (build actively
          // running) keeps the running film mounted instead of minting a
          // blank. Genuinely-missing ids keep the blank fallback below.
          if (still && still.id !== id && !canEnterEditor(still.implementationPlan, useStudioStore.getState().agentActivity)) {
            navigate(`/studio/${still.id}`, { replace: true });
            return;
          }
          const fallback = await createBlankProject();
          navigate(`/studio/${fallback.id}`, { replace: true });
        }
      } else {
        const fallback = await createBlankProject();
        if (!cancelled) navigate(`/studio/${fallback.id}`, { replace: true });
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [id, openProject, createBlankProject, navigate]);

  // Studio keyboard shortcuts (Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z, Spacebar Play/Pause, Delete/Backspace Layer, AE P/S/R/T/U/F9/[/])
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable ||
            target.getAttribute?.('contenteditable') === 'true')
      );

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (inInput) return;
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }

      if (!inInput && !editingLayerId && e.code === 'Space') {
        e.preventDefault();
        togglePlaying();
        return;
      }

      if (!inInput && !editingLayerId && selectedLayerId && (e.key === 'Delete' || e.key === 'Backspace')) {
        // Build is watch-only: editing keys never delete (playback keys below stay live).
        if (studioMode === 'build') return;
        e.preventDefault();
        const state = useStudioStore.getState();
        if (state.vectorMode && state.vectorTool === 'node' && state.vectorSelectedNodes.length) {
          state.executeVectorCommand('deleteNode', { nodes: state.vectorSelectedNodes });
          return;
        }
        deleteSelectedLayer();
        return;
      }

      if (inInput || editingLayerId || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }

      const lower = e.key.toLowerCase();
      const channelShortcutMap: Record<string, 'position' | 'scale' | 'rotation' | 'opacity' | 'all'> = {
        p: 'position',
        s: 'scale',
        r: 'rotation',
        t: 'opacity',
        u: 'all',
      };
      if (lower in channelShortcutMap) {
        e.preventDefault();
        window.dispatchEvent(
          new CustomEvent('m2m:timeline-channel-filter', {
            detail: { channel: channelShortcutMap[lower] },
          })
        );
        return;
      }

      if (e.key === 'F9') {
        const state = useStudioStore.getState();
        const doc = state.activeProject?.doc;
        const beatId = state.selectedBeatId ?? doc?.beats[0]?.id;
        const layerId = state.selectedLayerId;
        if (!doc || !beatId || !layerId) return;
        const beat = doc.beats.find((b) => b.id === beatId);
        const layer = beat?.layers.find((l) => l.id === layerId);
        if (!layer || !layer.motionKeyframes || layer.motionKeyframes.length === 0) return;
        e.preventDefault();
        state.mutateDoc(
          'easy_ease_keyframes',
          `Easy-eased ${layer.motionKeyframes.length} keyframes on ${layer.name || layer.kind}`,
          (d) => ({
            ...d,
            beats: d.beats.map((b) =>
              b.id !== beatId
                ? b
                : {
                    ...b,
                    layers: b.layers.map((l) =>
                      l.id !== layerId
                        ? l
                        : {
                            ...l,
                            motionKeyframes: (l.motionKeyframes ?? []).map((kf) => ({
                              ...kf,
                              easing: 'easeInOut' as const,
                            })),
                          }
                    ),
                  }
            ),
          })
        );
        return;
      }

      if (e.key === '[' || e.key === ']') {
        // Build is watch-only: trims never mutate (playback/scrub keys stay live).
        if (studioMode === 'build') return;
        const state = useStudioStore.getState();
        const doc = state.activeProject?.doc;
        const beatId = state.selectedBeatId ?? doc?.beats[0]?.id;
        const layerId = state.selectedLayerId;
        if (!doc || !beatId || !layerId) return;
        const beatIdx = doc.beats.findIndex((b) => b.id === beatId);
        if (beatIdx < 0) return;
        const beat = doc.beats[beatIdx];
        const layer = beat.layers.find((l) => l.id === layerId);
        if (!layer) return;
        e.preventDefault();
        const beatStartSec = doc.beats.slice(0, beatIdx).reduce((acc, b) => acc + b.durationSec, 0);
        const localSec = Math.max(0, Math.min(beat.durationSec, state.currentTimeSec - beatStartSec));
        const currentIn = layer.inSec ?? layer.delaySec ?? 0;
        const currentOut = layer.outSec ?? beat.durationSec;

        if (e.key === '[') {
          const maxIn = Math.max(0, currentOut - 0.15);
          const nextIn = Math.round(Math.max(0, Math.min(maxIn, localSec)) * 100) / 100;
          state.mutateDoc(
            'trim_layer_in',
            `Trimmed ${layer.name || layer.kind} in-point to ${nextIn.toFixed(2)}s`,
            (d) => ({
              ...d,
              beats: d.beats.map((b) =>
                b.id !== beatId
                  ? b
                  : {
                      ...b,
                      layers: b.layers.map((l) => (l.id === layerId ? { ...l, inSec: nextIn } : l)),
                    }
              ),
            })
          );
        } else {
          const minOut = Math.min(beat.durationSec, currentIn + 0.15);
          const nextOut = Math.round(Math.max(minOut, Math.min(beat.durationSec, localSec)) * 100) / 100;
          state.mutateDoc(
            'trim_layer_out',
            `Trimmed ${layer.name || layer.kind} out-point to ${nextOut.toFixed(2)}s`,
            (d) => ({
              ...d,
              beats: d.beats.map((b) =>
                b.id !== beatId
                  ? b
                  : {
                      ...b,
                      layers: b.layers.map((l) => (l.id === layerId ? { ...l, outSec: nextOut } : l)),
                    }
              ),
            })
          );
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, togglePlaying, deleteSelectedLayer, selectedLayerId, editingLayerId, studioMode]);

  if (!activeProject) {
    return (
      <div
        style={{
          height: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--m2m-bg-canvas)',
          color: 'var(--m2m-text-secondary)',
        }}
      >
        Loading M2M Studio...
      </div>
    );
  }

  const hasKey = byok.apiKey.trim().length > 0;
  const activeSkill = activeProject.doc.tasteSkillId
    ? getSkillById(activeProject.doc.tasteSkillId)
    : undefined;

  // Three-mode shell gates (Plan default / Build / Editor) — render before the
  // viewport layouts so every form factor shares the same mode semantics.
  if (studioMode === 'plan') {
    return (
      <div className="m2m-plan-studio" style={{ display: 'flex', flexDirection: 'column', height: '100dvh', minHeight: 0, background: 'var(--m2m-bg-cinema)' }}>
        <header className="m2m-studio-topbar m2m-shell-topbar">
          <div className="m2m-shell-topbar-main">
            <button type="button" className="m2m-btn m2m-btn-ghost" style={{ padding: '5px 9px', flexShrink: 0 }} onClick={() => navigate('/projects')} title={projectSwitchLocked ? 'Pause the agent first to leave this film.' : 'Back to Projects Hub'} disabled={projectSwitchLocked}><ArrowLeft size={14} /> Projects</button>
            <BrandLogo alt="M2" style={{ height: '21px' }} />
            <span className="m2m-mono m2m-topbar-hint" style={{ fontSize: '11px', color: 'var(--m2m-text-secondary)' }}>Plan — chat &amp; storyboard. Nothing builds here; Handover to Build is the only trigger.</span>
          </div>
          <StudioModeSwitch mode={studioMode} onChange={changeStudioMode} disabledModes={lockedModes} lockedTitles={lockedTitles} />
        </header>
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', maxWidth: '980px', width: '100%', margin: '0 auto' }}>
          <AgentRailPanel planOnly />
        </div>
        <ProviderSettingsModal />
        <InEditorSkillPicker isOpen={skillPickerOpen} onClose={() => setSkillPickerOpen(false)} />
        {isExportModalOpen && <Suspense fallback={null}><ExportFlightModal /></Suspense>}
        <AppToastHost />
      </div>
    );
  }
  if (studioMode === 'build') {
    return (
      <div className="m2m-build-studio" style={{ display: 'flex', flexDirection: 'column', height: '100dvh', minHeight: 0, background: 'var(--m2m-bg-cinema)' }}>
        <header className="m2m-studio-topbar m2m-shell-topbar">
          <div className="m2m-shell-topbar-main">
            <button type="button" className="m2m-btn m2m-btn-ghost" style={{ padding: '5px 9px', flexShrink: 0 }} onClick={() => navigate('/projects')} title={projectSwitchLocked ? 'Pause the agent first to leave this film.' : 'Back to Projects Hub'} disabled={projectSwitchLocked}><ArrowLeft size={14} /> Projects</button>
            <BrandLogo alt="M2" style={{ height: '21px' }} />
            <span className="m2m-mono m2m-topbar-hint" style={{ fontSize: '11px', color: 'var(--m2m-text-secondary)' }}>Build — watch-only canvas. Nothing here edits the film.</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            <StudioModeSwitch mode={studioMode} onChange={changeStudioMode} disabledModes={lockedModes} lockedTitles={lockedTitles} />
          </div>
        </header>
        <main style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' }}><StageViewport compact={viewportMode === 'mobilePortrait' || viewportMode === 'compactLandscape'} readOnly /></main>
        <BuildBottomBar />
        <BuildDriverHost />
        <ProviderSettingsModal />
        <AppToastHost />
      </div>
    );
  }

  /* ========================================================================
     LAYOUT A: DESKTOP & TABLETS (>=900px, non-tall-phone) — 4-ZONE CINEMA DESK
     ======================================================================== */
  if (viewportMode === 'desktop') {
    return (
      <div className="m2m-desktop-studio" data-pro-mode={proMode}>
        <header className="m2m-studio-topbar" style={{ justifyContent: 'space-between', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ padding: '5px 9px', flexShrink: 0 }}
              onClick={() => navigate('/projects')}
              title={projectSwitchLocked ? 'Pause the agent first to leave this film.' : 'Back to Projects Hub'}
              disabled={projectSwitchLocked}
            >
              <ArrowLeft size={14} /> Projects
            </button>

            <BrandLogo alt="M2" style={{ height: '21px' }} />

            <span
              className="m2m-badge m2m-mono"
              title={M2M_VERSION_TOOLTIP}
              style={{ fontSize: '10px', padding: '2px 6px', flexShrink: 0 }}
            >
              M2 ENGINE {M2M_ENGINE_VERSION}
            </span>

            <span
              style={{
                fontWeight: 700,
                fontSize: '14px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {titleEditing ? <input autoFocus aria-label="Project title" className="m2m-input" value={titleDraft} onClick={(e) => e.stopPropagation()} onChange={(e) => setTitleDraft(e.target.value)} onBlur={() => { const title = titleDraft.trim(); if (title && title !== activeProject.doc.title) mutateDoc('rename_project', `Renamed project to ${title}`, (doc) => ({ ...doc, title })); setTitleEditing(false); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setTitleDraft(activeProject.doc.title); setTitleEditing(false); } }} style={{ height: '30px', minWidth: '120px', maxWidth: '240px', padding: '3px 8px', font: 'inherit', fontWeight: 700 }} /> : <button type="button" title="Rename project" aria-label={`Rename project: ${activeProject.doc.title}`} onClick={() => { setTitleDraft(activeProject.doc.title); setTitleEditing(true); }} style={{ appearance: 'none', border: 0, padding: '3px 5px', margin: '-3px -5px', background: 'transparent', color: 'inherit', font: 'inherit', fontWeight: 'inherit', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'text', maxWidth: '100%' }}>{activeProject.doc.title}</button>}
            </span>

            <button
              type="button"
              className="m2m-btn"
              style={{
                padding: '4px 9px',
                fontSize: '11px',
                flexShrink: 1,
                minWidth: 0,
                maxWidth: '148px',
                overflow: 'hidden',
                background: activeSkill ? 'var(--m2m-accent-soft)' : undefined,
                borderColor: activeSkill ? 'var(--m2m-border-accent)' : undefined,
              }}
              onClick={() => setSkillPickerOpen(true)}
              aria-label="Open Taste Skill Picker"
              title={activeSkill ? `Active Taste Skill: ${activeSkill.name} (click to switch)` : 'Switch active Taste Skill without leaving Studio'}
              data-testid="studio-active-skill-pill"
            >
              <Sparkles size={12} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {activeSkill ? activeSkill.name : 'Taste Skill'}
              </span>
            </button>

            {proMode && qaReport && (
              <span
                className="m2m-badge m2m-mono"
                style={{
                  color: qaReport.score >= 90 ? 'var(--m2m-ok)' : 'var(--m2m-warn)',
                  flexShrink: 0,
                }}
              >
                <ShieldCheck size={12} /> Polish {qaReport.score}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexShrink: 0 }}>
            <StudioModeSwitch mode={studioMode} onChange={changeStudioMode} disabledModes={lockedModes} lockedTitles={lockedTitles} />
            <button
              type="button"
              data-testid="pro-mode-toggle"
              aria-pressed={proMode}
              className={`m2m-btn ${proMode ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
              style={{ padding: '5px 8px', fontSize: '11px' }}
              onClick={() => {
                const next = !proMode;
                setProMode(next);
                writeStoredProMode(next);
                if (!next && desktopLeftTab === 'characters') {
                  setDesktopLeftTab('add');
                }
              }}
              title={proMode ? 'Pro Mode (Full Dope Sheet, Shaders, Keyframes & Rigs) — click for Calm Create Mode' : 'Create Mode (Presets, Slots & Taste Focus) — click for Full Pro Mode'}
            >
              {proMode ? 'Pro Mode' : 'Create Mode'}
            </button>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ padding: '5px 8px', fontSize: '11px' }}
              onClick={() => setLeftCollapsed((v) => !v)}
              title={leftCollapsed ? 'Show Tools & AI Column' : 'Hide Tools & AI Column'}
            >
              {leftCollapsed ? <PanelLeftOpen size={13} /> : <PanelLeftClose size={13} />}
              <span>{leftCollapsed ? 'Show Tools' : 'Hide Tools'}</span>
            </button>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ padding: '5px 8px', fontSize: '11px' }}
              onClick={() => setTimelineCollapsed((v) => !v)}
              title={timelineCollapsed ? 'Show Timeline Column' : 'Hide Timeline Column'}
            >
              <Film size={13} />
              <span>{timelineCollapsed ? 'Show Timeline' : 'Hide Timeline'}</span>
            </button>

            <button
              type="button"
              className="m2m-btn"
              style={{ padding: '5px 9px' }}
              disabled={undoStack.length === 0}
              onClick={undo}
              title="Undo (Ctrl/Cmd+Z)"
            >
              <Undo2 size={14} />
              <span className="m2m-mono" style={{ fontSize: '11px' }}>
                {undoStack.length}
              </span>
            </button>

            <button
              type="button"
              className="m2m-btn"
              style={{ padding: '5px 9px' }}
              disabled={redoStack.length === 0}
              onClick={redo}
              title="Redo (Ctrl/Cmd+Shift+Z)"
            >
              <Redo2 size={14} />
            </button>

            <button
              type="button"
              className="m2m-btn"
              style={{ padding: '5px 9px' }}
              onClick={triggerCommandPaletteOpen}
              aria-label="Open Command Bar"
              title="Open Studio Command Bar (⌘K / Ctrl+K)"
            >
              <Command size={13} />
              <span className="m2m-mono" style={{ fontSize: '11px' }}>
                ⌘K
              </span>
            </button>

            <button
              type="button"
              className="m2m-btn"
              style={{ padding: '5px 10px' }}
              onClick={() => setProviderModalOpen(true)}
            >
              <KeyRound size={13} style={{ color: hasKey ? 'var(--m2m-ok)' : 'var(--m2m-text-muted)' }} />
              <span>{hasKey ? `${byok.providerId}` : 'AI Key'}</span>
            </button>

            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ padding: '5px 9px' }}
              onClick={toggleTheme}
              title="Toggle Light / Dark Theme"
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ padding: '5px 9px', fontSize: '11px' }}
              disabled={isCreatingShare}
              onClick={async () => {
                if (isCreatingShare) return;
                setIsCreatingShare(true);
                try {
                  const res = await createShareLink(activeProject.doc, { projectId: activeProject.id });
                  const modeLabel = res.cached ? 'Short Link (Cached)' : 'Cloudflare Short Link';
                  setStudioShareState({ title: activeProject.doc.title, url: res.url, modeLabel });
                } catch (err) {
                  // Phase C: never mint fallback links - tell the user and stop.
                  showAppToast(err instanceof Error ? err.message : "Can't generate a share link right now. Try again later.", 'error');
                } finally {
                  setIsCreatingShare(false);
                }
              }}
              title="Share Watch Link"
            >
              {isCreatingShare ? 'Sharing…' : 'Share'}
            </button>
            <button
              type="button"
              className="m2m-btn"
              style={{ padding: '5px 9px', fontSize: 'var(--m2m-font-md)' }}
              onClick={() => setStoryboardOpen(true)}
              title="Open Visual Storyboard & Slide Exporter"
            >
              <LayoutGrid size={13} /> Storyboard
            </button>
            <button
              type="button"
              className="m2m-btn m2m-btn-primary"
              style={{ padding: '6px 12px' }}
              onClick={() => setExportModalOpen(true)}
            >
              <Download size={14} /> Export
            </button>
          </div>
        </header>

        <div
          className="m2m-desktop-body"
          data-aspect={activeProject.doc.format.aspectRatio}
          data-col1-collapsed={leftCollapsed}
          data-col2-collapsed={timelineCollapsed}
        >
          {/* Column 1: Primary Workspace (Single-Line Tabs + AI / Inspector / Layers / Assets) */}
          <aside className="m2m-zone-rail" style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '6px',
                padding: '7px 10px',
                borderBottom: '1px solid var(--m2m-border-subtle)',
              }}
            >
              <div className="m2m-desktop-tabs-strip">
                {([
                  { id: 'add' as const, label: 'Layers', icon: <Plus size={12} /> },
                  { id: 'placeholders' as const, label: 'Slots', icon: <ImageIcon size={12} /> },
                  { id: 'assets' as const, label: 'Assets', icon: <FolderOpen size={12} /> },
                  { id: 'properties' as const, label: 'Props', icon: <SlidersHorizontal size={12} /> },
                  { id: 'look' as const, label: 'Style', icon: <Palette size={12} /> },
                  { id: 'camera' as const, label: 'Camera', icon: <Camera size={12} /> },
                  { id: 'format' as const, label: 'Audio', icon: <Film size={12} /> },
                  { id: 'director' as const, label: 'AI', icon: <Bot size={12} /> },
                  ...(proMode ? [{ id: 'characters' as const, label: 'Rigs', icon: <Bone size={12} /> }] : []),
                ]).map((tab) => {
                  const active = desktopLeftTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      data-studio-left-tab={tab.id}
                      type="button"
                      onClick={() => setDesktopLeftTab(tab.id)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '4px',
                        padding: '5px 8px',
                        fontSize: '11px',
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                        borderRadius: 'var(--m2m-radius-sm)',
                        border: `1px solid ${active ? 'var(--m2m-border-accent)' : 'transparent'}`,
                        background: active ? 'var(--m2m-accent-soft)' : 'transparent',
                        color: active ? 'var(--m2m-text-primary)' : 'var(--m2m-text-secondary)',
                        cursor: 'pointer',
                      }}
                    >
                      {tab.icon} {tab.label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="m2m-btn m2m-btn-ghost"
                onClick={() => setLeftCollapsed(true)}
                title="Minimize Tools Column"
                aria-label="Minimize Tools Column"
                style={{ padding: '5px', flexShrink: 0 }}
              >
                <PanelLeftClose size={14} />
              </button>
            </div>

            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              {desktopLeftTab === 'add' && <ComponentPalette />}
              {desktopLeftTab === 'placeholders' && <PlaceholdersPanel />}
              {desktopLeftTab === 'assets' && <div style={{ padding: '10px', overflowY: 'auto', flex: 1 }}><ProjectAssetsPanel /></div>}
              {(desktopLeftTab === 'properties' || desktopLeftTab === 'look' || desktopLeftTab === 'camera' || desktopLeftTab === 'format') && (
                <InspectorPanel forcedSection={desktopLeftTab} proMode={proMode} />
              )}
              {desktopLeftTab === 'characters' && <CharactersPanel />}
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: desktopLeftTab === 'director' ? 'flex' : 'none',
                  flexDirection: 'column',
                }}
              >
                <AgentRailPanel />
              </div>
            </div>
          </aside>

          {/* Column 2: Vertical Timeline & Beat Tools */}
          <section className="m2m-zone-timeline-col" aria-label="Timeline Column">
            <TimelineDock layout="vertical" compact={!proMode} />
          </section>

          {/* Column 3: Full-Height Dynamic Stage Canvas */}
          <main className="m2m-zone-stage" style={{ position: 'relative' }}>
            {(leftCollapsed || timelineCollapsed) && (
              <div
                style={{
                  position: 'absolute',
                  bottom: '14px',
                  left: '14px',
                  zIndex: 30,
                  display: 'flex',
                  gap: '6px',
                }}
              >
                {leftCollapsed && (
                  <button
                    type="button"
                    className="m2m-btn"
                    onClick={() => setLeftCollapsed(false)}
                    title="Open Tools & AI Column"
                    aria-label="Open Tools & AI Column"
                    style={{
                      padding: '6px 10px',
                      fontSize: '11px',
                      boxShadow: 'var(--m2m-shadow-lg)',
                    }}
                  >
                    <PanelLeftOpen size={13} /> Tools
                  </button>
                )}
                {timelineCollapsed && (
                  <button
                    type="button"
                    className="m2m-btn"
                    onClick={() => setTimelineCollapsed(false)}
                    title="Open Timeline Column"
                    aria-label="Open Timeline Column"
                    style={{
                      padding: '6px 10px',
                      fontSize: '11px',
                      boxShadow: 'var(--m2m-shadow-lg)',
                    }}
                  >
                    <Film size={13} /> Timeline
                  </button>
                )}
              </div>
            )}
            <StageViewport />
          </main>
        </div>

        {layersDrawerOpen && (() => {
        const beat = activeProject.doc.beats.find((b) => b.id === selectedBeatId) ?? activeProject.doc.beats[0];
        return <div onClick={() => closeLayersDrawer()} style={{ position: 'fixed', inset: 0, zIndex: 120, background: 'color-mix(in srgb, var(--m2m-overlay) 78%, var(--m2m-cinema-mat) 22%)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', display: 'flex', justifyContent: 'flex-end' }}><aside onClick={(e) => e.stopPropagation()} style={{ width: 'min(88vw, 360px)', height: '100%', background: 'var(--m2m-bg-panel)', borderLeft: '1px solid var(--m2m-border-strong)', padding: '14px', overflowY: 'auto', boxShadow: 'var(--m2m-shadow-lg)' }}><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}><strong><Layers size={15} style={{ verticalAlign: 'middle' }} /> Layers · {beat.layers.length}</strong><button className="m2m-btn" onClick={() => closeLayersDrawer()}>Done</button></div><div style={{ display: 'flex', gap: '6px', marginBottom: '10px', flexWrap: 'wrap' }}><button className={`m2m-btn ${isMultiSelectMode ? 'm2m-btn-primary' : ''}`} aria-pressed={isMultiSelectMode} onClick={() => { setMultiSelectMode(!isMultiSelectMode); if (isMultiSelectMode && selectedLayerIds.length > 1) selectLayer(selectedLayerIds[selectedLayerIds.length - 1]); }}><Layers size={12} /> Multi-select</button><button className="m2m-btn" disabled={selectedLayerIds.length < 2} onClick={groupSelectedLayers}><Link2 size={12} /> Group</button><button className="m2m-btn" disabled={selectedLayerIds.length === 0} onClick={ungroupSelectedLayers}><Unlink2 size={12} /> Ungroup</button></div><div style={{ fontSize: '11px', color: 'var(--m2m-text-secondary)', marginBottom: '10px' }}>Tap a layer to select only it. Enable Multi-select to select two or more, then Group them so dragging any member moves the complete logo or artwork together.</div><div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>{beat.layers.filter((layer, layerIndex, allLayers) => !layer.groupId || allLayers.findIndex((candidate) => candidate.groupId === layer.groupId) === layerIndex).map((layer) => { const index = beat.layers.indexOf(layer); const groupMembers = layer.groupId ? beat.layers.filter((member) => member.groupId === layer.groupId) : [layer]; const isGroup = groupMembers.length > 1; const groupNumber = isGroup ? beat.layers.filter((candidate, candidateIndex, allLayers) => candidate.groupId && allLayers.findIndex((first) => first.groupId === candidate.groupId) === candidateIndex).findIndex((candidate) => candidate.groupId === layer.groupId) + 1 : 0; const selected = groupMembers.some((member) => selectedLayerIds.includes(member.id)); const expanded = expandedLayerId === (layer.groupId ?? layer.id); return <div key={layer.groupId ?? layer.id} data-layer-index={index} style={{ border: `1px solid ${selected ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'}`, borderRadius: 'var(--m2m-radius-sm)', background: selected ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-inset)' }} onPointerMove={(e) => { if (!draggedLayerId) return; const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-layer-index]') as HTMLElement | null; const targetIndex = Number(target?.dataset.layerIndex); if (Number.isFinite(targetIndex)) reorderLayerToIndex(draggedLayerId, targetIndex); }} onPointerUp={() => setDraggedLayerId(null)}><div style={{ display: 'grid', gridTemplateColumns: '36px 1fr 40px', alignItems: 'center' }}><button type="button" className="m2m-btn m2m-btn-ghost" aria-label={`Drag ${layer.name}`} style={{ padding: '8px 4px', touchAction: 'none', cursor: 'grab' }} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDraggedLayerId(layer.id); }}><GripVertical size={15} /></button><button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => { if (isGroup && !isMultiSelectMode) { selectLayer(groupMembers[0].id); groupMembers.slice(1).forEach((member) => selectLayer(member.id, { additive: true })); } else selectLayer(layer.id, { additive: isMultiSelectMode }); }} style={{ justifyContent: 'space-between', minWidth: 0 }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: isGroup ? 700 : undefined }}>{isGroup ? `Group ${String(groupNumber).padStart(2, '0')}` : `[${layer.kind}] ${layer.name}`}</span><span className="m2m-mono" style={{ fontSize: '9px' }}>{isGroup ? `${groupMembers.length} ITEMS` : ''}</span></button><button type="button" className="m2m-btn" aria-label={`${expanded ? 'Hide' : 'Show'} actions for ${layer.name}`} aria-expanded={expanded} title="Show layer actions" onClick={() => setExpandedLayerId(expanded ? null : (layer.groupId ?? layer.id))} style={{ minWidth: '36px', minHeight: '36px', padding: '6px', border: '1px solid var(--m2m-border-strong)', background: expanded ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-surface)' }}><ChevronDown size={20} strokeWidth={2.5} style={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 160ms ease' }} /></button></div>{expanded && isGroup && <div style={{ margin: '0 6px', padding: '6px 8px', borderLeft: '2px solid var(--m2m-border-accent)', background: 'var(--m2m-bg-surface)' }}>{groupMembers.map((member) => <button key={member.id} type="button" className="m2m-btn m2m-btn-ghost" onClick={() => selectLayer(member.id)} style={{ width: '100%', justifyContent: 'flex-start', fontSize: '11px' }}>[{member.kind}] {member.name}</button>)}</div>}{expanded && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '5px', padding: '6px' }}><button type="button" className="m2m-btn" disabled={index === beat.layers.length - 1} onClick={() => { selectLayer(layer.id); reorderSelectedLayer('forward'); }}><ArrowUp size={12} /> Bring Forward</button><button type="button" className="m2m-btn" disabled={index === 0} onClick={() => { selectLayer(layer.id); reorderSelectedLayer('backward'); }}><ArrowDown size={12} /> Send Backward</button><button type="button" className="m2m-btn" onClick={() => { selectLayer(layer.id); duplicateSelectedLayer(); }}><Copy size={12} /> Duplicate Layer</button><button type="button" className="m2m-btn" onClick={() => { selectLayer(layer.id); deleteSelectedLayer(); }}><Trash2 size={12} /> Delete</button></div>}</div>; })}</div></aside></div>;
      })()}

      <InEditorSkillPicker isOpen={skillPickerOpen} onClose={() => setSkillPickerOpen(false)} />
      <ProviderSettingsModal />
        {storyboardOpen && (
          <Suspense fallback={null}>
            <StoryboardModal open={storyboardOpen} onClose={() => setStoryboardOpen(false)} />
          </Suspense>
        )}
        {isExportModalOpen && <Suspense fallback={null}><ExportFlightModal /></Suspense>}
      </div>
    );
  }

  /* ========================================================================
     LAYOUT A2: PORTRAIT "DESKTOP SITE" ON PHONES (900..1080px, H/W >= 1.55)
     Eliminates the tall empty vertical pit & narrow side-rail clipping by
     stacking Full-Width Stage -> Full-Width Timeline -> 50/50 Dual Pro Docks!
     ======================================================================== */
  if (viewportMode === 'desktopPortraitPhone') {
    return (
      <div className="m2m-desktop-portrait-studio">
        <header
          className="m2m-studio-topbar"
          style={{
            minHeight: '50px',
            height: 'auto',
            flexWrap: 'wrap',
            padding: '6px 12px',
            justifyContent: 'space-between',
            gap: '8px',
            overflowX: 'visible',
            overflowY: 'visible',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ padding: '4px 8px', flexShrink: 0 }}
              onClick={() => navigate('/projects')}
              title={projectSwitchLocked ? 'Pause the agent first to leave this film.' : 'Back to Projects Hub'}
              disabled={projectSwitchLocked}
            >
              <ArrowLeft size={14} /> Projects
            </button>
            <BrandLogo alt="M2" style={{ height: '19px' }} />
            <span className="m2m-badge m2m-mono" style={{ fontSize: 'var(--m2m-font-xs)', padding: '2px 6px', flexShrink: 0 }}>
              {M2M_ENGINE_VERSION}
            </span>
            <span
              style={{
                fontWeight: 700,
                fontSize: '13.5px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {titleEditing ? <input autoFocus aria-label="Project title" className="m2m-input" value={titleDraft} onClick={(e) => e.stopPropagation()} onChange={(e) => setTitleDraft(e.target.value)} onBlur={() => { const title = titleDraft.trim(); if (title && title !== activeProject.doc.title) mutateDoc('rename_project', `Renamed project to ${title}`, (doc) => ({ ...doc, title })); setTitleEditing(false); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setTitleDraft(activeProject.doc.title); setTitleEditing(false); } }} style={{ height: '30px', minWidth: '120px', maxWidth: '240px', padding: '3px 8px', font: 'inherit', fontWeight: 700 }} /> : <button type="button" title="Rename project" aria-label={`Rename project: ${activeProject.doc.title}`} onClick={() => { setTitleDraft(activeProject.doc.title); setTitleEditing(true); }} style={{ appearance: 'none', border: 0, padding: '3px 5px', margin: '-3px -5px', background: 'transparent', color: 'inherit', font: 'inherit', fontWeight: 'inherit', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'text', maxWidth: '100%' }}>{activeProject.doc.title}</button>}
            </span>
            <button
              type="button"
              className="m2m-btn"
              style={{
                padding: '4px 9px',
                fontSize: '11px',
                flexShrink: 1,
                minWidth: 0,
                maxWidth: '148px',
                overflow: 'hidden',
                background: activeSkill ? 'var(--m2m-accent-soft)' : undefined,
                borderColor: activeSkill ? 'var(--m2m-border-accent)' : undefined,
              }}
              onClick={() => setSkillPickerOpen(true)}
              aria-label="Open Taste Skill Picker"
              title={activeSkill ? `Active Taste Skill: ${activeSkill.name} (click to switch)` : 'Switch active Taste Skill without leaving Studio'}
              data-testid="studio-active-skill-pill"
            >
              <Sparkles size={12} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {activeSkill ? activeSkill.name : 'Taste Skill'}
              </span>
            </button>

            {qaReport && (
              <span
                className="m2m-badge m2m-mono"
                style={{
                  color: qaReport.score >= 90 ? 'var(--m2m-ok)' : 'var(--m2m-warn)',
                  flexShrink: 0,
                }}
              >
                <ShieldCheck size={11} /> QA {qaReport.score}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            <StudioModeSwitch mode={studioMode} onChange={changeStudioMode} disabledModes={lockedModes} lockedTitles={lockedTitles} />
            <button
              type="button"
              className="m2m-btn"
              style={{ padding: '4px 8px' }}
              disabled={undoStack.length === 0}
              onClick={undo}
              title="Undo"
            >
              <Undo2 size={14} />
              <span className="m2m-mono" style={{ fontSize: '11px' }}>
                {undoStack.length}
              </span>
            </button>
            <button
              type="button"
              className="m2m-btn"
              style={{ padding: '4px 8px' }}
              disabled={redoStack.length === 0}
              onClick={redo}
              title="Redo"
            >
              <Redo2 size={14} />
            </button>
            <button
              type="button"
              className="m2m-btn"
              style={{ padding: '4px 9px' }}
              onClick={() => setProviderModalOpen(true)}
            >
              <KeyRound size={13} style={{ color: hasKey ? 'var(--m2m-ok)' : 'var(--m2m-text-muted)' }} />
              <span>{hasKey ? `BYOK · ${byok.providerId}` : 'BYOK'}</span>
            </button>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ padding: '4px 8px' }}
              onClick={toggleTheme}
            >
              {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            <button
              type="button"
              className="m2m-btn m2m-btn-primary"
              style={{ padding: '5px 11px' }}
              onClick={() => setExportModalOpen(true)}
            >
              <Download size={13} /> Export
            </button>
          </div>
        </header>

        {/* Full-Width Cinema Stage */}
        <main className="m2m-zone-stage">
          <StageViewport />
        </main>

        {/* Full-Width Auto-Scrolling Timeline Strip */}
        <section className="m2m-zone-timeline">
          <TimelineDock compact={!proMode} />
        </section>

        {/* spacious 50/50 Dual Bottom Pro Docks (~490px each -> zero clipped buttons or tabs!) */}
        <div className="m2m-desktop-portrait-docks">
          <aside className="m2m-zone-rail" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr 1fr',
                gap: '4px',
                padding: '8px 10px',
                borderBottom: '1px solid var(--m2m-border-subtle)',
              }}
            >
              <button
                type="button"
                onClick={() => setDesktopLeftTab('add')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  padding: '6px 4px',
                  fontSize: '12px',
                  fontWeight: 700,
                  borderRadius: 'var(--m2m-radius-sm)',
                  border: `1px solid ${desktopLeftTab === 'add' ? 'var(--m2m-border-accent)' : 'transparent'}`,
                  background: desktopLeftTab === 'add' ? 'var(--m2m-accent-soft)' : 'transparent',
                  color: desktopLeftTab === 'add' ? 'var(--m2m-text-primary)' : 'var(--m2m-text-secondary)',
                  cursor: 'pointer',
                }}
              >
                <Plus size={13} /> Add Layers
              </button>
              <button
                type="button"
                onClick={() => setDesktopLeftTab('director')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  padding: '6px 4px',
                  fontSize: '12px',
                  fontWeight: 700,
                  borderRadius: 'var(--m2m-radius-sm)',
                  border: `1px solid ${desktopLeftTab === 'director' ? 'var(--m2m-border-accent)' : 'transparent'}`,
                  background: desktopLeftTab === 'director' ? 'var(--m2m-accent-soft)' : 'transparent',
                  color: desktopLeftTab === 'director' ? 'var(--m2m-text-primary)' : 'var(--m2m-text-secondary)',
                  cursor: 'pointer',
                }}
              >
                <Bot size={13} /> AI Director
              </button>
              <button
                type="button"
                onClick={() => setDesktopLeftTab('characters')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  padding: '6px 4px',
                  fontSize: '12px',
                  fontWeight: 700,
                  borderRadius: 'var(--m2m-radius-sm)',
                  border: `1px solid ${desktopLeftTab === 'characters' ? 'var(--m2m-border-accent)' : 'transparent'}`,
                  background: desktopLeftTab === 'characters' ? 'var(--m2m-accent-soft)' : 'transparent',
                  color: desktopLeftTab === 'characters' ? 'var(--m2m-text-primary)' : 'var(--m2m-text-secondary)',
                  cursor: 'pointer',
                }}
              >
                <Users size={13} /> Characters
              </button>
            </div>
            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              {desktopLeftTab === 'add' && <ComponentPalette />}
              {desktopLeftTab === 'placeholders' && <PlaceholdersPanel />}
              {desktopLeftTab === 'assets' && <div style={{ padding: '10px', overflowY: 'auto', flex: 1 }}><ProjectAssetsPanel /></div>}
              {desktopLeftTab === 'characters' && <CharactersPanel />}
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: desktopLeftTab === 'director' ? 'flex' : 'none',
                  flexDirection: 'column',
                }}
              >
                <AgentRailPanel />
              </div>
            </div>
          </aside>

          <aside className="m2m-zone-inspector" style={{ minHeight: 0 }}>
            <InspectorPanel proMode={proMode} />
          </aside>
        </div>

        <InEditorSkillPicker isOpen={skillPickerOpen} onClose={() => setSkillPickerOpen(false)} />
      <ProviderSettingsModal />
        {storyboardOpen && (
          <Suspense fallback={null}>
            <StoryboardModal open={storyboardOpen} onClose={() => setStoryboardOpen(false)} />
          </Suspense>
        )}
        {isExportModalOpen && <Suspense fallback={null}><ExportFlightModal /></Suspense>}
      </div>
    );
  }

  /* ========================================================================
     LAYOUT C: COMPACT SMALL-PHONE LANDSCAPE (height <= 540px, width > height)
     Side-by-Side Stage Monitor (Left) + 7-Tab Studio Deck (Right) so phone
     landscape never crushes the canvas vertically!
     ======================================================================== */
  if (viewportMode === 'compactLandscape') {
    return (
      <div className="m2m-landscape-phone-studio">
        <header
          style={{
            minHeight: '40px',
            height: 'auto',
            flexWrap: 'wrap',
            padding: '4px 10px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            background: 'var(--m2m-bg-surface)',
            borderBottom: '1px solid var(--m2m-border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ height: '26px', padding: '0 6px' }}
              onClick={() => navigate('/projects')}
              aria-label="Projects"
              title={projectSwitchLocked ? 'Pause the agent first to leave this film.' : 'Projects'}
              disabled={projectSwitchLocked}
            >
              <ArrowLeft size={14} />
            </button>
            <BrandLogo alt="M2" style={{ height: '16px' }} />
            <span className="m2m-badge m2m-mono" style={{ fontSize: '9px', padding: '1px 5px', flexShrink: 0 }}>
              {M2M_ENGINE_VERSION}
            </span>
            <span
              style={{
                fontWeight: 700,
                fontSize: '12px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {titleEditing ? <input autoFocus aria-label="Project title" className="m2m-input" value={titleDraft} onClick={(e) => e.stopPropagation()} onChange={(e) => setTitleDraft(e.target.value)} onBlur={() => { const title = titleDraft.trim(); if (title && title !== activeProject.doc.title) mutateDoc('rename_project', `Renamed project to ${title}`, (doc) => ({ ...doc, title })); setTitleEditing(false); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setTitleDraft(activeProject.doc.title); setTitleEditing(false); } }} style={{ height: '30px', minWidth: '120px', maxWidth: '240px', padding: '3px 8px', font: 'inherit', fontWeight: 700 }} /> : <button type="button" title="Rename project" aria-label={`Rename project: ${activeProject.doc.title}`} onClick={() => { setTitleDraft(activeProject.doc.title); setTitleEditing(true); }} style={{ appearance: 'none', border: 0, padding: '3px 5px', margin: '-3px -5px', background: 'transparent', color: 'inherit', font: 'inherit', fontWeight: 'inherit', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'text', maxWidth: '100%' }}>{activeProject.doc.title}</button>}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
            <StudioModeSwitch mode={studioMode} onChange={changeStudioMode} disabledModes={lockedModes} lockedTitles={lockedTitles} />
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ height: '26px', padding: '0 6px' }}
              disabled={undoStack.length === 0}
              onClick={undo}
              aria-label="Undo"
            >
              <Undo2 size={13} />
            </button>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ height: '26px', padding: '0 6px' }}
              onClick={() => setProviderModalOpen(true)}
              aria-label="BYOK Vault"
            >
              <KeyRound size={13} style={{ color: hasKey ? 'var(--m2m-ok)' : 'var(--m2m-text-secondary)' }} />
            </button>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ height: '26px', padding: '0 6px' }}
              onClick={toggleTheme}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
            </button>
            <button
              type="button"
              className="m2m-btn m2m-btn-primary"
              style={{ height: '26px', padding: '0 9px', fontSize: '11px' }}
              onClick={() => setExportModalOpen(true)}
            >
              <Download size={11} /> Export
            </button>
          </div>
        </header>

        <div className="m2m-landscape-phone-body">
          {/* Left Pane: Full-Height Cinema Stage Monitor */}
          <main style={{ position: 'relative', height: '100%', minHeight: 0, overflow: 'hidden' }}>
            <StageViewport compact />
          </main>

          {/* Right Pane: Side-by-Side 7-Tab Studio Deck */}
          <section
            style={{
              height: '100%',
              minHeight: 0,
              background: 'var(--m2m-bg-surface)',
              borderLeft: '1px solid var(--m2m-border-strong)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(8, minmax(0, 1fr))',
                gap: '2px',
                padding: '4px 6px',
                borderBottom: '1px solid var(--m2m-border-subtle)',
                flexShrink: 0,
              }}
            >
              {[
                { id: 'add' as const, label: '+ Add', icon: <Plus size={12} /> },
                { id: 'placeholders' as const, label: 'Slots', icon: <ImageIcon size={12} /> },
                { id: 'assets' as const, label: 'Assets', icon: <FolderOpen size={12} /> },
                { id: 'properties' as const, label: 'Props', icon: <SlidersHorizontal size={12} /> },
                { id: 'beats' as const, label: 'Beats', icon: <Film size={12} /> },
                { id: 'director' as const, label: 'AI', icon: <Bot size={12} /> },
                { id: 'characters' as const, label: 'Rig', icon: <Bone size={12} /> },
                { id: 'look' as const, label: 'Style', icon: <Palette size={12} /> },
                { id: 'camera' as const, label: 'Cam', icon: <Camera size={12} /> },
                { id: 'format' as const, label: 'Audio', icon: <Volume2 size={12} /> },
              ].map((item) => {
                const active = mobileActiveTab === item.id;
                return (
                  <button
                    key={item.id}
                    data-studio-left-tab={item.id}
                    type="button"
                    onClick={() => setMobileTab(item.id)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '1px',
                      padding: '4px 1px',
                      fontSize: 'var(--m2m-font-xs)',
                      fontWeight: 600,
                      borderRadius: 'var(--m2m-radius-sm)',
                      border: `1px solid ${active ? 'var(--m2m-border-accent)' : 'transparent'}`,
                      background: active ? 'var(--m2m-accent-soft)' : 'transparent',
                      color: active ? 'var(--m2m-text-primary)' : 'var(--m2m-text-secondary)',
                      cursor: 'pointer',
                      minWidth: 0,
                    }}
                  >
                    {item.icon}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
              {mobileActiveTab === 'add' && <ComponentPalette />}
              {mobileActiveTab === 'placeholders' && <PlaceholdersPanel />}
              {mobileActiveTab === 'assets' && <ProjectAssetsPanel />}
              {mobileActiveTab === 'properties' && <InspectorPanel forcedSection="properties" proMode={proMode} />}
              {mobileActiveTab === 'beats' && <TimelineDock compact />}
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: mobileActiveTab === 'director' ? 'flex' : 'none',
                  flexDirection: 'column',
                }}
              >
                <AgentRailPanel />
              </div>
              {mobileActiveTab === 'characters' && <CharactersPanel />}
              {mobileActiveTab === 'look' && <InspectorPanel forcedSection="look" proMode={proMode} />}
              {mobileActiveTab === 'camera' && <InspectorPanel forcedSection="camera" proMode={proMode} />}
              {mobileActiveTab === 'format' && <InspectorPanel forcedSection="format" proMode={proMode} />}
            </div>
          </section>
        </div>

        <InEditorSkillPicker isOpen={skillPickerOpen} onClose={() => setSkillPickerOpen(false)} />
      <ProviderSettingsModal />
        {storyboardOpen && (
          <Suspense fallback={null}>
            <StoryboardModal open={storyboardOpen} onClose={() => setStoryboardOpen(false)} />
          </Suspense>
        )}
        {isExportModalOpen && <Suspense fallback={null}><ExportFlightModal /></Suspense>}
      </div>
    );
  }

  /* ========================================================================
     LAYOUT B: MOBILE (<900px) — POCKET STUDIO + OVERLAY DRAWER
     The canvas frame is STATIC: it is laid out above the minimised tab strip
     and never resizes. The drawer floats over it (frosted glass while it
     covers the stage) and snaps minimised / midway / full. Drag the handle,
     or tap it to cycle.
     ======================================================================== */
  // Drag release only: the snap is chosen by the drag (or the window-control
  // pill above the sheet) — there is deliberately no tap-to-cycle left.
  const sheetOverCanvas = sheetDragHeight !== null ? sheetDragHeight > SHEET_PEEK_PX + 6 : mobileSheetSnap !== 'peek';
  const sheetContentVisible = sheetDragHeight !== null ? sheetDragHeight > SHEET_PEEK_PX + 24 : mobileSheetSnap !== 'peek';
  const sheetHeightStyle = sheetDragHeight !== null ? `${sheetDragHeight}px` : mobileSheetSnap === 'peek' ? `${SHEET_PEEK_PX}px` : mobileSheetSnap === 'half' ? '52%' : '100%';

  const onSheetHandlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const wrapH = sheetWrapRef.current?.getBoundingClientRect().height ?? window.innerHeight;
    sheetDragRef.current = { startY: e.clientY, startHeight: sheetDragHeight ?? sheetSnapHeightPx(mobileSheetSnap, wrapH), wrapH, moved: false };
  };
  const onSheetHandlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = sheetDragRef.current;
    if (!drag) return;
    const dy = drag.startY - e.clientY;
    if (Math.abs(dy) > 5) drag.moved = true;
    if (drag.moved) setSheetDragHeight(clampSheetHeight(drag.startHeight + dy, drag.wrapH));
  };
  const onSheetHandlePointerUp = () => {
    const drag = sheetDragRef.current;
    sheetDragRef.current = null;
    if (!drag) return;
    sheetDragMovedRef.current = drag.moved;
    if (drag.moved) {
      setMobileSheetSnap(nearestSheetSnap(sheetDragHeight ?? drag.startHeight, drag.wrapH));
      setSheetDragHeight(null);
    }
  };

  return (
    <div className="m2m-mobile-studio">
      <header
        style={{
          minHeight: '48px',
          height: 'auto',
          flexWrap: 'wrap',
          padding: '4px 10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          background: 'var(--m2m-bg-surface)',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ padding: '4px 6px' }}
            onClick={() => navigate('/projects')}
            aria-label="Projects"
            title={projectSwitchLocked ? 'Pause the agent first to leave this film.' : 'Projects'}
            disabled={projectSwitchLocked}
          >
            <ArrowLeft size={15} />
          </button>
          <BrandLogo alt="M2" style={{ height: '18px' }} />
          <span
            className="m2m-badge m2m-mono"
            title={M2M_VERSION_TOOLTIP}
            style={{ fontSize: 'var(--m2m-font-xs)', padding: '1px 5px', flexShrink: 0 }}
          >
            {M2M_ENGINE_VERSION}
          </span>
          <span
            style={{
              fontWeight: 700,
              fontSize: '13px',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {titleEditing ? <input autoFocus aria-label="Project title" className="m2m-input" value={titleDraft} onClick={(e) => e.stopPropagation()} onChange={(e) => setTitleDraft(e.target.value)} onBlur={() => { const title = titleDraft.trim(); if (title && title !== activeProject.doc.title) mutateDoc('rename_project', `Renamed project to ${title}`, (doc) => ({ ...doc, title })); setTitleEditing(false); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setTitleDraft(activeProject.doc.title); setTitleEditing(false); } }} style={{ height: '30px', minWidth: '120px', maxWidth: '240px', padding: '3px 8px', font: 'inherit', fontWeight: 700 }} /> : <button type="button" title="Rename project" aria-label={`Rename project: ${activeProject.doc.title}`} onClick={() => { setTitleDraft(activeProject.doc.title); setTitleEditing(true); }} style={{ appearance: 'none', border: 0, padding: '3px 5px', margin: '-3px -5px', background: 'transparent', color: 'inherit', font: 'inherit', fontWeight: 'inherit', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'text', maxWidth: '100%' }}>{activeProject.doc.title}</button>}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginLeft: 'auto' }}>
          <StudioModeSwitch mode={studioMode} onChange={changeStudioMode} disabledModes={lockedModes} lockedTitles={lockedTitles} />
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ padding: '4px 6px', fontSize: '11px' }}
            onClick={() => setSkillPickerOpen(true)}
            aria-label="Open Taste Skill Picker"
            title={activeSkill ? `Active Skill: ${activeSkill.name}` : 'Pick Taste Skill'}
          >
            <Sparkles size={13} />
          </button>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ padding: '5px 6px' }}
            disabled={undoStack.length === 0}
            onClick={undo}
            aria-label="Undo"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ padding: '5px 6px' }}
            onClick={() => setProviderModalOpen(true)}
            aria-label="BYOK Vault"
          >
            <KeyRound size={14} style={{ color: hasKey ? 'var(--m2m-ok)' : 'var(--m2m-text-secondary)' }} />
          </button>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ padding: '5px 6px' }}
            onClick={toggleTheme}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          <button
            type="button"
            className="m2m-btn m2m-btn-primary"
            style={{ height: '28px', padding: '0 9px', fontSize: 'var(--m2m-font-md)' }}
            onClick={() => setExportModalOpen(true)}
          >
            <Download size={12} /> Export
          </button>
        </div>
      </header>

      {/* Static stage + floating drawer: the stage frame is laid out once,
          above the minimised tab strip, and NEVER resizes. The drawer slides
          over it — frosted while it covers the canvas, so the film stays
          faintly visible underneath. */}
      <div ref={sheetWrapRef} style={{ position: 'relative', flex: 1, minHeight: 0 }}>
      <main style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: SHEET_PEEK_PX }}>
        <StageViewport compact />
      </main>

      {/* Overlay Snap Drawer (minimised / midway / full) */}
      <section
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 40,
          height: sheetHeightStyle,
          transition: sheetDragHeight !== null ? 'none' : 'height 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          background: sheetOverCanvas ? 'color-mix(in srgb, var(--m2m-bg-surface) 82%, transparent)' : 'var(--m2m-bg-surface)',
          backdropFilter: sheetOverCanvas ? 'blur(18px) saturate(1.35)' : undefined,
          WebkitBackdropFilter: sheetOverCanvas ? 'blur(18px) saturate(1.35)' : undefined,
          borderTop: '1px solid var(--m2m-border-strong)',
          borderTopLeftRadius: 'var(--m2m-radius-lg)',
          borderTopRightRadius: 'var(--m2m-radius-lg)',
          boxShadow: 'var(--m2m-shadow-floating)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '5px 10px 7px',
            borderBottom: '1px solid var(--m2m-border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
            flexShrink: 0,
          }}
        >
          {/* Drawer chrome (owner directive): drag the pill to resize, or use
              the window controls at the right — minimise = midway, maximise =
              full screen, close = drawer shut at the bottom. The old
              tap-to-cycle handle is gone. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              aria-label="Drag to resize the drawer"
              onPointerDown={onSheetHandlePointerDown}
              onPointerMove={onSheetHandlePointerMove}
              onPointerUp={onSheetHandlePointerUp}
              onPointerCancel={() => { sheetDragRef.current = null; setSheetDragHeight(null); }}
              style={{
                flex: 1,
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                background: 'transparent',
                border: 'none',
                cursor: 'grab',
                padding: '8px 0 4px',
                touchAction: 'none',
              }}
            >
              <span aria-hidden style={{ width: '38px', height: '4.5px', borderRadius: '999px', background: 'var(--m2m-border-strong)' }} />
            </button>
            <div
              role="group"
              aria-label="Drawer size"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '2px',
                padding: '3px',
                borderRadius: '999px',
                background: 'var(--m2m-bg-inset)',
                border: '1px solid var(--m2m-border-subtle)',
                flexShrink: 0,
              }}
            >
              {[
                { snap: 'half' as const, label: 'Minimise — midway', icon: <Minus size={12} /> },
                { snap: 'full' as const, label: 'Maximise — full screen', icon: <Square size={11} /> },
                { snap: 'peek' as const, label: 'Close — drawer at the bottom', icon: <X size={12} /> },
              ].map((item) => {
                const active = mobileSheetSnap === item.snap && sheetDragHeight === null;
                return (
                  <button
                    key={item.snap}
                    type="button"
                    title={item.label}
                    aria-label={item.label}
                    aria-pressed={active}
                    onClick={() => setMobileSheetSnap(item.snap)}
                    style={{
                      width: '27px',
                      height: '21px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: '999px',
                      border: 'none',
                      cursor: 'pointer',
                      background: active ? 'var(--m2m-accent-soft)' : 'transparent',
                      color: active ? 'var(--m2m-text-primary)' : 'var(--m2m-text-muted)',
                    }}
                  >
                    {item.icon}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: '2px' }}>
            {[
              { id: 'add' as const, label: '+ Add', icon: <Plus size={13} /> },
              { id: 'placeholders' as const, label: 'Slots', icon: <ImageIcon size={13} /> },
              { id: 'assets' as const, label: 'Assets', icon: <FolderOpen size={13} /> },
              { id: 'properties' as const, label: 'Props', icon: <SlidersHorizontal size={13} /> },
              { id: 'beats' as const, label: 'Beats', icon: <Film size={13} /> },
              { id: 'director' as const, label: 'Director', icon: <Bot size={13} /> },
              { id: 'characters' as const, label: 'Rigs', icon: <Bone size={13} /> },
              { id: 'look' as const, label: 'Style', icon: <Palette size={13} /> },
              { id: 'camera' as const, label: 'Camera', icon: <Camera size={13} /> },
              { id: 'format' as const, label: 'Audio', icon: <Volume2 size={13} /> },
            ].map((item) => {
              const active = mobileActiveTab === item.id;
              return (
                <button
                  key={item.id}
                  data-studio-left-tab={item.id}
                  type="button"
                  onClick={() => {
                    setMobileTab(item.id);
                    if (mobileSheetSnap === 'peek') setMobileSheetSnap('half');
                  }}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '2px',
                    padding: '5px 1px',
                    fontSize: '10px',
                    fontWeight: 600,
                    borderRadius: 'var(--m2m-radius-sm)',
                    border: `1px solid ${active ? 'var(--m2m-border-accent)' : 'transparent'}`,
                    background: active ? 'var(--m2m-accent-soft)' : 'transparent',
                    color: active ? 'var(--m2m-text-primary)' : 'var(--m2m-text-secondary)',
                    cursor: 'pointer',
                    minWidth: 0,
                  }}
                >
                  {item.icon}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: sheetContentVisible ? 'flex' : 'none', flexDirection: 'column' }}>
          {mobileActiveTab === 'add' && <ComponentPalette />}
          {mobileActiveTab === 'placeholders' && <PlaceholdersPanel />}
          {mobileActiveTab === 'assets' && <ProjectAssetsPanel />}
          {mobileActiveTab === 'properties' && <InspectorPanel forcedSection="properties" proMode={proMode} />}
          {mobileActiveTab === 'beats' && <TimelineDock compact />}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: mobileActiveTab === 'director' ? 'flex' : 'none',
              flexDirection: 'column',
            }}
          >
            <AgentRailPanel />
          </div>
          {mobileActiveTab === 'characters' && (
            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              <CharactersPanel />
            </div>
          )}
          {mobileActiveTab === 'look' && <InspectorPanel forcedSection="look" proMode={proMode} />}
          {mobileActiveTab === 'camera' && <InspectorPanel forcedSection="camera" proMode={proMode} />}
          {mobileActiveTab === 'format' && <InspectorPanel forcedSection="format" proMode={proMode} />}
        </div>
      </section>
      </div>

      {layersDrawerOpen && (() => {
        const beat = activeProject.doc.beats.find((b) => b.id === selectedBeatId) ?? activeProject.doc.beats[0];
        return <div onClick={() => closeLayersDrawer()} style={{ position: 'fixed', inset: 0, zIndex: 120, background: 'color-mix(in srgb, var(--m2m-overlay) 78%, var(--m2m-cinema-mat) 22%)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', display: 'flex', justifyContent: 'flex-end' }}><aside onClick={(e) => e.stopPropagation()} style={{ width: 'min(88vw, 360px)', height: '100%', background: 'var(--m2m-bg-panel)', borderLeft: '1px solid var(--m2m-border-strong)', padding: '14px', overflowY: 'auto' }}><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}><strong><Layers size={15} style={{ verticalAlign: 'middle' }} /> Layers · {beat.layers.length}</strong><button className="m2m-btn" onClick={() => closeLayersDrawer()}>Done</button></div><div style={{ display: 'flex', gap: '6px', marginBottom: '10px', flexWrap: 'wrap' }}><button className={`m2m-btn ${isMultiSelectMode ? 'm2m-btn-primary' : ''}`} aria-pressed={isMultiSelectMode} onClick={() => { setMultiSelectMode(!isMultiSelectMode); if (isMultiSelectMode && selectedLayerIds.length > 1) selectLayer(selectedLayerIds[selectedLayerIds.length - 1]); }}><Layers size={12} /> Multi-select</button><button className="m2m-btn" disabled={selectedLayerIds.length < 2} onClick={groupSelectedLayers}><Link2 size={12} /> Group</button><button className="m2m-btn" disabled={selectedLayerIds.length === 0} onClick={ungroupSelectedLayers}><Unlink2 size={12} /> Ungroup</button></div><div style={{ fontSize: '11px', color: 'var(--m2m-text-secondary)', marginBottom: '10px' }}>Tap selects one layer. Enable Multi-select to select several, then Group. Dragging any grouped member moves the entire artwork together.</div><div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>{beat.layers.filter((layer, layerIndex, allLayers) => !layer.groupId || allLayers.findIndex((candidate) => candidate.groupId === layer.groupId) === layerIndex).map((layer) => { const index = beat.layers.indexOf(layer); const groupMembers = layer.groupId ? beat.layers.filter((member) => member.groupId === layer.groupId) : [layer]; const isGroup = groupMembers.length > 1; const groupNumber = isGroup ? beat.layers.filter((candidate, candidateIndex, allLayers) => candidate.groupId && allLayers.findIndex((first) => first.groupId === candidate.groupId) === candidateIndex).findIndex((candidate) => candidate.groupId === layer.groupId) + 1 : 0; const selected = groupMembers.some((member) => selectedLayerIds.includes(member.id)); const expanded = expandedLayerId === (layer.groupId ?? layer.id); return <div key={layer.groupId ?? layer.id} data-layer-index={index} style={{ border: `1px solid ${selected ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'}`, borderRadius: 'var(--m2m-radius-sm)', background: selected ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-inset)' }} onPointerMove={(e) => { if (!draggedLayerId) return; const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-layer-index]') as HTMLElement | null; const targetIndex = Number(target?.dataset.layerIndex); if (Number.isFinite(targetIndex)) reorderLayerToIndex(draggedLayerId, targetIndex); }} onPointerUp={() => setDraggedLayerId(null)}><div style={{ display: 'grid', gridTemplateColumns: '36px 1fr 40px', alignItems: 'center' }}><button type="button" className="m2m-btn m2m-btn-ghost" aria-label={`Drag ${layer.name}`} style={{ padding: '8px 4px', touchAction: 'none', cursor: 'grab' }} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDraggedLayerId(layer.id); }}><GripVertical size={15} /></button><button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => { if (isGroup && !isMultiSelectMode) { selectLayer(groupMembers[0].id); groupMembers.slice(1).forEach((member) => selectLayer(member.id, { additive: true })); } else selectLayer(layer.id, { additive: isMultiSelectMode }); }} style={{ justifyContent: 'space-between', minWidth: 0 }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: isGroup ? 700 : undefined }}>{isGroup ? `Group ${String(groupNumber).padStart(2, '0')}` : `[${layer.kind}] ${layer.name}`}</span><span className="m2m-mono" style={{ fontSize: '9px' }}>{isGroup ? `${groupMembers.length} ITEMS` : ''}</span></button><button type="button" className="m2m-btn" aria-label={`${expanded ? 'Hide' : 'Show'} actions for ${layer.name}`} aria-expanded={expanded} title="Show layer actions" onClick={() => setExpandedLayerId(expanded ? null : (layer.groupId ?? layer.id))} style={{ minWidth: '36px', minHeight: '36px', padding: '6px', border: '1px solid var(--m2m-border-strong)', background: expanded ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-surface)' }}><ChevronDown size={20} strokeWidth={2.5} style={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 160ms ease' }} /></button></div>{expanded && isGroup && <div style={{ margin: '0 6px', padding: '6px 8px', borderLeft: '2px solid var(--m2m-border-accent)', background: 'var(--m2m-bg-surface)' }}>{groupMembers.map((member) => <button key={member.id} type="button" className="m2m-btn m2m-btn-ghost" onClick={() => selectLayer(member.id)} style={{ width: '100%', justifyContent: 'flex-start', fontSize: '11px' }}>[{member.kind}] {member.name}</button>)}</div>}{expanded && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '5px', padding: '6px' }}><button type="button" className="m2m-btn" disabled={index === beat.layers.length - 1} onClick={() => { selectLayer(layer.id); reorderSelectedLayer('forward'); }}><ArrowUp size={12} /> Bring Forward</button><button type="button" className="m2m-btn" disabled={index === 0} onClick={() => { selectLayer(layer.id); reorderSelectedLayer('backward'); }}><ArrowDown size={12} /> Send Backward</button><button type="button" className="m2m-btn" onClick={() => { selectLayer(layer.id); duplicateSelectedLayer(); }}><Copy size={12} /> Duplicate Layer</button><button type="button" className="m2m-btn" onClick={() => { selectLayer(layer.id); deleteSelectedLayer(); }}><Trash2 size={12} /> Delete</button></div>}</div>; })}</div></aside></div>;
      })()}

      <InEditorSkillPicker isOpen={skillPickerOpen} onClose={() => setSkillPickerOpen(false)} />
      <ProviderSettingsModal />
      {storyboardOpen && (
        <Suspense fallback={null}>
          <StoryboardModal open={storyboardOpen} onClose={() => setStoryboardOpen(false)} />
        </Suspense>
      )}
      <AppToastHost />
      {studioShareState && (
        <ShareModal
          isOpen={true}
          onClose={() => setStudioShareState(null)}
          title={studioShareState.title}
          url={studioShareState.url}
          modeLabel={studioShareState.modeLabel}
        />
      )}
      {isExportModalOpen && <Suspense fallback={null}><ExportFlightModal /></Suspense>}
    </div>
  );
};
