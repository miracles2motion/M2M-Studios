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
  Redo2,
  ShieldCheck,
  Sun,
  Undo2,
} from 'lucide-react';
import { InspectorPanel } from '../inspector/InspectorPanel';
import { AgentRailPanel } from '../rail/AgentRailPanel';
import { StageViewport } from '../stage/StageViewport';
import { useStudioStore } from '../store/studioStore';
import { TimelineDock } from '../timeline/TimelineDock';
import { ExportFlightModal } from './ExportFlightModal';
import { ProviderSettingsModal } from './ProviderSettingsModal';

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 1024);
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
  const createNewProject = useStudioStore((s) => s.createNewProject);
  const undoStack = useStudioStore((s) => s.undoStack);
  const redoStack = useStudioStore((s) => s.redoStack);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const togglePlaying = useStudioStore((s) => s.togglePlaying);
  const qaReport = useStudioStore((s) => s.qaReport);
  const byok = useStudioStore((s) => s.byok);
  const setProviderModalOpen = useStudioStore((s) => s.setProviderModalOpen);
  const setExportModalOpen = useStudioStore((s) => s.setExportModalOpen);
  const mobileActiveTab = useStudioStore((s) => s.mobileActiveTab);
  const setMobileTab = useStudioStore((s) => s.setMobileTab);
  const mobileSheetSnap = useStudioStore((s) => s.mobileSheetSnap);
  const setMobileSheetSnap = useStudioStore((s) => s.setMobileSheetSnap);

  // Load project by route param
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (id) {
        const ok = await openProject(id);
        if (!ok && !cancelled) {
          const fallback = await createNewProject();
          navigate(`/studio/${fallback.id}`, { replace: true });
        }
      } else {
        const fallback = await createNewProject();
        if (!cancelled) navigate(`/studio/${fallback.id}`, { replace: true });
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [id, openProject, createNewProject, navigate]);

  // Studio keyboard shortcuts (Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z, Spacebar Play/Pause)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }

      if (!inInput && e.code === 'Space') {
        e.preventDefault();
        togglePlaying();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, togglePlaying]);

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
     LAYOUT A: DESKTOP (>=1024px) — 4-ZONE CINEMA DESK
     ======================================================================== */
  if (isDesktop) {
    return (
      <div className="m2m-desktop-studio">
        {/* Zone 0: Top Command Bar */}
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
              style={{ height: '22px', width: 'auto', objectFit: 'contain' }}
            />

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

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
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
              <Download size={14} /> Export (.json / .mp4)
            </button>
          </div>
        </header>

        {/* 4-Zone Cinema Desk Body */}
        <div className="m2m-desktop-body">
          {/* Zone 1: Left AI Co-Director Rail */}
          <aside className="m2m-zone-rail">
            <AgentRailPanel />
          </aside>

          {/* Center Column: Stage + Bottom Timeline Dock */}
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
     LAYOUT B: MOBILE (<1024px) — POCKET STUDIO + SNAP BOTTOM SHEET
     ======================================================================== */
  const sheetHeight = mobileSheetSnap === 'peek' ? '150px' : mobileSheetSnap === 'half' ? '44dvh' : '70dvh';

  const cycleSnap = () => {
    setMobileSheetSnap(mobileSheetSnap === 'peek' ? 'half' : mobileSheetSnap === 'half' ? 'full' : 'peek');
  };

  return (
    <div className="m2m-mobile-studio">
      {/* Compact Top Mobile Bar */}
      <header
        style={{
          height: '48px',
          padding: '0 12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'var(--m2m-bg-surface)',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ padding: '4px 7px' }}
            onClick={() => navigate('/projects')}
            aria-label="Projects"
          >
            <ArrowLeft size={15} />
          </button>
          <img src="/brands/m2/logo-gradient.png" alt="M2" style={{ height: '19px', width: 'auto' }} />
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

        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ padding: '5px 7px' }}
            disabled={undoStack.length === 0}
            onClick={undo}
            aria-label="Undo"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ padding: '5px 7px' }}
            onClick={toggleTheme}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          <button
            type="button"
            className="m2m-btn m2m-btn-primary"
            style={{ padding: '5px 9px', fontSize: '11.5px' }}
            onClick={() => setExportModalOpen(true)}
          >
            <Download size={13} /> Export
          </button>
        </div>
      </header>

      {/* Upper Theater Stage */}
      <main style={{ flex: 1, minHeight: '180px', position: 'relative' }}>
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
        {/* Drag / Tap Snap Handle + 5 Ergonomic Thumb Tabs */}
        <div
          style={{
            padding: '6px 10px 8px',
            borderBottom: '1px solid var(--m2m-border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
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
              fontSize: '10.5px',
              fontFamily: 'var(--m2m-font-mono)',
              cursor: 'pointer',
              padding: '2px 10px',
            }}
          >
            <ChevronUp size={12} /> Sheet: {mobileSheetSnap.toUpperCase()}
          </button>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '4px' }}>
            {[
              { id: 'beats' as const, label: 'Beats', icon: <Film size={13} /> },
              { id: 'director' as const, label: 'Director', icon: <Bot size={13} /> },
              { id: 'look' as const, label: 'Look', icon: <Palette size={13} /> },
              { id: 'camera' as const, label: 'Camera', icon: <Camera size={13} /> },
              { id: 'export' as const, label: 'Vault', icon: <KeyRound size={13} /> },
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
                    gap: '3px',
                    padding: '6px 2px',
                    fontSize: '11px',
                    fontWeight: 600,
                    borderRadius: 'var(--m2m-radius-sm)',
                    border: `1px solid ${active ? 'var(--m2m-accent)' : 'transparent'}`,
                    background: active ? 'var(--m2m-accent-soft)' : 'transparent',
                    color: active ? 'var(--m2m-text-primary)' : 'var(--m2m-text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Mobile Tab Content */}
        <div style={{ flex: 1, overflow: 'hidden' }}>
          {mobileActiveTab === 'beats' && <TimelineDock compact />}
          {mobileActiveTab === 'director' && <AgentRailPanel />}
          {mobileActiveTab === 'look' && <InspectorPanel forcedSection="look" />}
          {mobileActiveTab === 'camera' && <InspectorPanel forcedSection="camera" />}
          {mobileActiveTab === 'export' && (
            <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button
                type="button"
                className="m2m-btn m2m-btn-primary"
                onClick={() => setExportModalOpen(true)}
              >
                <Download size={14} /> Open Export & Flight-Recorder JSON
              </button>
              <button type="button" className="m2m-btn" onClick={() => setProviderModalOpen(true)}>
                <KeyRound size={14} /> Open Multi-Provider BYOK Vault ({byok.providerId})
              </button>
            </div>
          )}
        </div>
      </section>

      <ProviderSettingsModal />
      <ExportFlightModal />
    </div>
  );
};
