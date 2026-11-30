import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bot,
  Camera,
  ChevronUp,
  Download,
  Film,
  KeyRound,
  Moon,
  Palette,
  Plus,
  Redo2,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Undo2,
  Volume2,
} from 'lucide-react';
import { ComponentPalette } from '../inspector/ComponentPalette';
import { InspectorPanel } from '../inspector/InspectorPanel';
import { AgentRailPanel } from '../rail/AgentRailPanel';
import { StageViewport } from '../stage/StageViewport';
import { useStudioStore } from '../store/studioStore';
import { TimelineDock } from '../timeline/TimelineDock';
import { aspectRatioSchema, type AspectRatio } from '../types/motionDoc';
import { M2M_ENGINE_VERSION, M2M_VERSION_TOOLTIP } from '../version';
import { ExportFlightModal } from './ExportFlightModal';
import { ProviderSettingsModal } from './ProviderSettingsModal';

function useIsDesktop(): boolean {
  // >= 900px supports both desktop monitors AND Android Chrome "Desktop site" (980px)!
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 900 : true
  );
  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 900);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return isDesktop;
}

export const StudioEditor: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();

  const theme = useStudioStore((s) => s.theme);
  const toggleTheme = useStudioStore((s) => s.toggleTheme);
  const activeProject = useStudioStore((s) => s.activeProject);
  const openProject = useStudioStore((s) => s.openProject);
  const createBlankProject = useStudioStore((s) => s.createBlankProject);
  const undoStack = useStudioStore((s) => s.undoStack);
  const redoStack = useStudioStore((s) => s.redoStack);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const togglePlaying = useStudioStore((s) => s.togglePlaying);
  const deleteSelectedLayer = useStudioStore((s) => s.deleteSelectedLayer);
  const selectedLayerId = useStudioStore((s) => s.selectedLayerId);
  const editingLayerId = useStudioStore((s) => s.editingLayerId);
  const qaReport = useStudioStore((s) => s.qaReport);
  const byok = useStudioStore((s) => s.byok);
  const setProviderModalOpen = useStudioStore((s) => s.setProviderModalOpen);
  const setExportModalOpen = useStudioStore((s) => s.setExportModalOpen);
  const setProjectAspectRatio = useStudioStore((s) => s.setProjectAspectRatio);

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
        if (!ok && !cancelled) {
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

  // Studio keyboard shortcuts (Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z, Spacebar Play/Pause, Delete/Backspace Layer)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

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
        e.preventDefault();
        deleteSelectedLayer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, togglePlaying, deleteSelectedLayer, selectedLayerId, editingLayerId]);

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

  /* ========================================================================
     LAYOUT A: DESKTOP (>=900px) — 4-ZONE CINEMA DESK
     ======================================================================== */
  if (isDesktop) {
    return (
      <div className="m2m-desktop-studio">
        <header className="m2m-studio-topbar" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ padding: '5px 9px' }}
              onClick={() => navigate('/projects')}
              title="Back to Projects Hub"
            >
              <ArrowLeft size={14} /> Projects
            </button>

            <img
              src="/brands/m2/logo-gradient.png"
              alt="M2"
              style={{ height: '21px', width: 'auto', objectFit: 'contain' }}
            />

            <span
              className="m2m-badge m2m-mono"
              title={M2M_VERSION_TOOLTIP}
              style={{ fontSize: '10px', padding: '2px 6px' }}
            >
              M2 ENGINE {M2M_ENGINE_VERSION}
            </span>

            <span style={{ fontWeight: 700, fontSize: '14px' }}>{activeProject.doc.title}</span>

            {qaReport && (
              <span
                className="m2m-badge m2m-mono"
                style={{
                  color: qaReport.score >= 90 ? 'var(--m2m-ok)' : 'var(--m2m-warn)',
                }}
              >
                <ShieldCheck size={12} /> QA {qaReport.score}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <select
              aria-label="Top Toolbar Aspect Ratio"
              className="m2m-select m2m-mono"
              value={activeProject.doc.format.aspectRatio}
              onChange={(e) => setProjectAspectRatio(e.target.value as AspectRatio, 'user')}
              style={{ height: '30px', width: 'auto', minWidth: '84px', fontSize: '11.5px', fontWeight: 700 }}
              title="Switch Canvas Orientation (9:16, 16:9, 1:1 / 4:4, 4:5, 5:4, 4:3)"
            >
              {aspectRatioSchema.options.map((ar) => (
                <option key={ar} value={ar}>
                  {ar === '1:1' ? '1:1 (4:4)' : ar}
                </option>
              ))}
            </select>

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
              style={{ padding: '5px 10px' }}
              onClick={() => setProviderModalOpen(true)}
            >
              <KeyRound size={13} style={{ color: hasKey ? 'var(--m2m-ok)' : 'var(--m2m-text-muted)' }} />
              <span>{hasKey ? `BYOK · ${byok.providerId}` : 'BYOK Vault'}</span>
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
              className="m2m-btn m2m-btn-primary"
              style={{ padding: '6px 12px' }}
              onClick={() => setExportModalOpen(true)}
            >
              <Download size={14} /> Export
            </button>
          </div>
        </header>

        <div className="m2m-desktop-body">
          {/* Zone 1: Left Component Palette (+ Add) & AI Co-Director Switcher */}
          <aside className="m2m-zone-rail" style={{ display: 'flex', flexDirection: 'column' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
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
            </div>

            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              {desktopLeftTab === 'add' && <ComponentPalette />}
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

          {/* Center Column: Interactive Stage + Auto-Scrolling Timeline Dock */}
          <div className="m2m-desktop-center">
            <main className="m2m-zone-stage">
              <StageViewport />
            </main>

            <section className="m2m-zone-timeline">
              <TimelineDock />
            </section>
          </div>

          {/* Zone 3: Right Context Inspector */}
          <aside className="m2m-zone-inspector">
            <InspectorPanel />
          </aside>
        </div>

        <ProviderSettingsModal />
        <ExportFlightModal />
      </div>
    );
  }

  /* ========================================================================
     LAYOUT B: MOBILE (<900px) — POCKET STUDIO + 5-TAB SNAP BOTTOM SHEET
     ======================================================================== */
  const sheetHeight = mobileSheetSnap === 'peek' ? '156px' : mobileSheetSnap === 'half' ? '44dvh' : '70dvh';

  const cycleSnap = () => {
    setMobileSheetSnap(mobileSheetSnap === 'peek' ? 'half' : mobileSheetSnap === 'half' ? 'full' : 'peek');
  };

  return (
    <div className="m2m-mobile-studio">
      <header
        style={{
          height: '48px',
          padding: '0 10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'var(--m2m-bg-surface)',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ padding: '4px 6px' }}
            onClick={() => navigate('/projects')}
            aria-label="Projects"
          >
            <ArrowLeft size={15} />
          </button>
          <img src="/brands/m2/logo-gradient.png" alt="M2" style={{ height: '18px', width: 'auto' }} />
          <span
            className="m2m-badge m2m-mono"
            title={M2M_VERSION_TOOLTIP}
            style={{ fontSize: '9.5px', padding: '1px 5px', flexShrink: 0 }}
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
            {activeProject.doc.title}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <select
            aria-label="Mobile Top Toolbar Aspect Ratio"
            className="m2m-select m2m-mono"
            value={activeProject.doc.format.aspectRatio}
            onChange={(e) => setProjectAspectRatio(e.target.value as AspectRatio, 'user')}
            style={{
              height: '28px',
              width: 'auto',
              minWidth: '64px',
              padding: '0 20px 0 7px',
              fontSize: '11px',
              fontWeight: 700,
              borderRadius: '999px',
            }}
            title="Switch Aspect Ratio"
          >
            {aspectRatioSchema.options.map((ar) => (
              <option key={ar} value={ar}>
                {ar}
              </option>
            ))}
          </select>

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
            style={{ height: '28px', padding: '0 9px', fontSize: '11.5px' }}
            onClick={() => setExportModalOpen(true)}
          >
            <Download size={12} /> Export
          </button>
        </div>
      </header>

      {/* Upper Direct-Manipulation Theater Stage */}
      <main style={{ flex: 1, minHeight: '190px', position: 'relative' }}>
        <StageViewport compact />
      </main>

      {/* Thumb-First Snap Bottom Sheet */}
      <section
        style={{
          height: sheetHeight,
          transition: 'height 220ms cubic-bezier(0.22, 1, 0.36, 1)',
          background: 'var(--m2m-bg-surface)',
          borderTop: '1px solid var(--m2m-border-strong)',
          borderTopLeftRadius: 'var(--m2m-radius-lg)',
          borderTopRightRadius: 'var(--m2m-radius-lg)',
          boxShadow: 'var(--m2m-shadow-floating)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            padding: '5px 10px 7px',
            borderBottom: '1px solid var(--m2m-border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
          }}
        >
          <button
            type="button"
            onClick={cycleSnap}
            style={{
              alignSelf: 'center',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              background: 'transparent',
              border: 'none',
              color: 'var(--m2m-text-muted)',
              fontSize: '10px',
              fontFamily: 'var(--m2m-font-mono)',
              cursor: 'pointer',
              padding: '2px 10px',
            }}
          >
            <ChevronUp size={12} /> Sheet: {mobileSheetSnap.toUpperCase()}
          </button>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '2px' }}>
            {[
              { id: 'add' as const, label: '+ Add', icon: <Plus size={13} /> },
              { id: 'properties' as const, label: 'Props', icon: <SlidersHorizontal size={13} /> },
              { id: 'beats' as const, label: 'Beats', icon: <Film size={13} /> },
              { id: 'director' as const, label: 'Director', icon: <Bot size={13} /> },
              { id: 'look' as const, label: 'Style', icon: <Palette size={13} /> },
              { id: 'camera' as const, label: 'Camera', icon: <Camera size={13} /> },
              { id: 'format' as const, label: 'Format', icon: <Volume2 size={13} /> },
            ].map((item) => {
              const active = mobileActiveTab === item.id;
              return (
                <button
                  key={item.id}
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

        <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          {mobileActiveTab === 'add' && <ComponentPalette />}
          {mobileActiveTab === 'properties' && <InspectorPanel forcedSection="properties" />}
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
          {mobileActiveTab === 'look' && <InspectorPanel forcedSection="look" />}
          {mobileActiveTab === 'camera' && <InspectorPanel forcedSection="camera" />}
          {mobileActiveTab === 'format' && <InspectorPanel forcedSection="format" />}
        </div>
      </section>

      <ProviderSettingsModal />
      <ExportFlightModal />
    </div>
  );
};
