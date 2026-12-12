import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Clock,
  Moon,
  Palette,
  RotateCcw,
  Settings,
  Sliders,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { importProjectJson } from '../export/projectJson';
import {
  getChromePerfPreference,
  resolveChromePerfTier,
  setChromePerfPreference,
  type ChromePerfPreference,
} from '../stage/chromePerfTier';
import { MiniStageThumbnail } from '../stage/MiniStageThumbnail';
import { DEFAULT_M2_BRAND, useStudioStore } from '../store/studioStore';
import {
  PROJECT_TRASH_RETENTION_DAYS,
  PROJECT_TRASH_RETENTION_MS,
  resolvePixelDimensions,
} from '../types/motionDoc';
import { M2M_ENGINE_VERSION, M2M_VERSION_TOOLTIP } from '../version';
import { HexColorField } from './HexColorField';
import { BrandLogo } from './LlmGuideModal';
import { ByokSettingsPanel } from './ProviderSettingsModal';
import { AppUpdatePanel } from './AppUpdatePanel';

export function formatTrashCountdown(trashedAt?: number | null, nowMs = Date.now()): string {
  if (!trashedAt) return `${PROJECT_TRASH_RETENTION_DAYS}d left`;
  const remainingMs = Math.max(0, PROJECT_TRASH_RETENTION_MS - (nowMs - trashedAt));
  if (remainingMs <= 0) return 'Expiring now';
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) return `Auto-deletes in ${days}d ${hours}h`;
  if (hours > 0) return `Auto-deletes in ${hours}h ${mins}m`;
  return `Auto-deletes in ${mins}m`;
}

export const TrashBinSection: React.FC<{ onRestoredOpen?: (projectId: string) => void }> = ({
  onRestoredOpen,
}) => {
  const trashedProjects = useStudioStore((s) => s.trashedProjects);
  const restoreProjectById = useStudioStore((s) => s.restoreProjectById);
  const permanentlyDeleteProjectById = useStudioStore((s) => s.permanentlyDeleteProjectById);
  const emptyTrash = useStudioStore((s) => s.emptyTrash);
  const purgeExpiredTrash = useStudioStore((s) => s.purgeExpiredTrash);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmEmptyStep, setConfirmEmptyStep] = useState<0 | 1>(0);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    void purgeExpiredTrash();
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
      void purgeExpiredTrash();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [purgeExpiredTrash]);

  return (
    <div
      className="m2m-card"
      style={{
        padding: '20px',
        background: 'var(--m2m-bg-surface)',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <Trash2 size={18} style={{ color: 'var(--m2m-danger)' }} />
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
            Trash ({trashedProjects.length})
          </h2>
          <span className="m2m-badge m2m-mono">
            {PROJECT_TRASH_RETENTION_DAYS}-Day Auto-Delete
          </span>
        </div>

        {trashedProjects.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {confirmEmptyStep === 1 ? (
              <>
                <button
                  type="button"
                  className="m2m-btn m2m-btn-ghost"
                  onClick={() => setConfirmEmptyStep(0)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="m2m-btn"
                  style={{
                    background: 'var(--m2m-danger-bg)',
                    color: 'var(--m2m-danger-text)',
                    borderColor: 'var(--m2m-danger-border)',
                  }}
                  onClick={() => {
                    setConfirmEmptyStep(0);
                    void emptyTrash();
                  }}
                >
                  <Trash2 size={13} /> Confirm Empty All ({trashedProjects.length})
                </button>
              </>
            ) : (
              <button
                type="button"
                className="m2m-btn"
                style={{
                  color: 'var(--m2m-danger-text)',
                  borderColor: 'var(--m2m-danger-border)',
                }}
                onClick={() => setConfirmEmptyStep(1)}
              >
                <Trash2 size={13} /> Empty Trash
              </button>
            )}
          </div>
        )}
      </div>

      <p style={{ margin: 0, fontSize: 'var(--m2m-font-base)', color: 'var(--m2m-text-secondary)', lineHeight: 1.5 }}>
        Projects moved to Trash stay recoverable for{' '}
        <strong>{PROJECT_TRASH_RETENTION_DAYS} days</strong> before being permanently deleted
        automatically. Restore a project anytime or delete it forever below.
      </p>

      {trashedProjects.length === 0 ? (
        <div
          style={{
            padding: '22px 16px',
            borderRadius: 'var(--m2m-radius-md)',
            background: 'var(--m2m-bg-inset)',
            border: '1px dashed var(--m2m-border-subtle)',
            textAlign: 'center',
            color: 'var(--m2m-text-muted)',
            fontSize: 'var(--m2m-font-base)',
          }}
        >
          Trash is empty. Deleted projects will appear here for {PROJECT_TRASH_RETENTION_DAYS} days
          before automatic removal.
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(275px, 1fr))',
            gap: '14px',
          }}
        >
          {trashedProjects.map((proj) => {
            const totalSec = proj.doc.beats.reduce((acc, b) => acc + b.durationSec, 0);
            const dims = resolvePixelDimensions(
              proj.doc.format.aspectRatio,
              proj.doc.format.resolutionTier
            );
            const isConfirmingThis = confirmDeleteId === proj.id;

            return (
              <div
                key={proj.id}
                className="m2m-card"
                style={{
                  padding: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '12px',
                  background: 'var(--m2m-bg-inset)',
                  border: '1px solid var(--m2m-border-subtle)',
                }}
              >
                <MiniStageThumbnail doc={proj.doc} heightPx={190} />

                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '6px',
                      marginBottom: '6px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span
                      className="m2m-badge m2m-mono"
                      style={{
                        background: 'var(--m2m-alert-bg)',
                        color: 'var(--m2m-alert-text)',
                        borderColor: 'var(--m2m-alert-border)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <Clock size={11} />
                      {formatTrashCountdown(proj.trashedAt, nowTick)}
                    </span>

                    <span
                      className="m2m-mono"
                      style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}
                    >
                      {proj.doc.beats.length} {proj.doc.beats.length === 1 ? 'beat' : 'beats'} ·{' '}
                      {totalSec.toFixed(1)}s
                    </span>
                  </div>

                  <h3 style={{ margin: '0 0 3px', fontSize: '15px', fontWeight: 700 }}>
                    {proj.doc.title}
                  </h3>
                  <div
                    className="m2m-mono"
                    style={{ fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-text-secondary)' }}
                  >
                    {dims.width}×{dims.height} · {proj.doc.format.aspectRatio}
                  </div>
                </div>

                {isConfirmingThis ? (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      padding: '8px',
                      borderRadius: 'var(--m2m-radius-sm)',
                      background: 'var(--m2m-danger-bg)',
                      border: '1px solid var(--m2m-danger-border)',
                    }}
                  >
                    <div
                      style={{
                        fontSize: 'var(--m2m-font-md)',
                        fontWeight: 600,
                        color: 'var(--m2m-danger-text)',
                      }}
                    >
                      Permanently delete forever? This cannot be undone.
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        className="m2m-btn"
                        style={{ flex: 1 }}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="m2m-btn"
                        style={{
                          flex: 1,
                          background: 'var(--m2m-danger-border)',
                          color: 'var(--m2m-text-on-brand)',
                          borderColor: 'var(--m2m-danger-border)',
                        }}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void permanentlyDeleteProjectById(proj.id);
                        }}
                      >
                        <Trash2 size={13} /> Delete Forever
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="m2m-btn m2m-btn-primary"
                      style={{ flex: 1 }}
                      onClick={async () => {
                        const res = await restoreProjectById(proj.id);
                        if (res && onRestoredOpen) {
                          onRestoredOpen(res.id);
                        }
                      }}
                    >
                      <RotateCcw size={14} /> Restore
                    </button>

                    <button
                      type="button"
                      className="m2m-btn"
                      style={{
                        color: 'var(--m2m-danger-text)',
                        borderColor: 'var(--m2m-danger-border)',
                      }}
                      onClick={() => setConfirmDeleteId(proj.id)}
                      title="Permanently Delete Forever"
                      aria-label={`Delete ${proj.doc.title} permanently`}
                    >
                      <Trash2 size={14} /> Delete Forever
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

type SettingsTabId = 'all' | 'brand' | 'byok' | 'trash' | 'workspace';

export const SettingsScreen: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const theme = useStudioStore((s) => s.theme);
  const setTheme = useStudioStore((s) => s.setTheme);
  const toggleTheme = useStudioStore((s) => s.toggleTheme);
  const projects = useStudioStore((s) => s.projects);
  const trashedProjects = useStudioStore((s) => s.trashedProjects);
  const hydrateProjects = useStudioStore((s) => s.hydrateProjects);
  const globalBrand = useStudioStore((s) => s.globalBrand);
  const updateGlobalBrand = useStudioStore((s) => s.updateGlobalBrand);
  const resetGlobalBrandToM2 = useStudioStore((s) => s.resetGlobalBrandToM2);
  const importProjectRecord = useStudioStore((s) => s.importProjectRecord);
  const byokProfiles = useStudioStore((s) => s.byokProfiles);

  const initialSection = (searchParams.get('section') as SettingsTabId | null) || 'all';
  const [activeTab, setActiveTab] = useState<SettingsTabId>(
    ['all', 'brand', 'byok', 'trash', 'workspace'].includes(initialSection)
      ? initialSection
      : 'all'
  );

  const [draftName, setDraftName] = useState(globalBrand.name);
  const [draftAccent, setDraftAccent] = useState(globalBrand.accent);
  const [draftSecondary, setDraftSecondary] = useState(globalBrand.secondary);
  const [draftLogo, setDraftLogo] = useState(globalBrand.customLogoDataUrl);
  const [brandSavedFlash, setBrandSavedFlash] = useState(false);
  const [importStatus, setImportStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [perfPref, setPerfPref] = useState<ChromePerfPreference>(() => getChromePerfPreference());
  const resolvedPerfTier = resolveChromePerfTier(perfPref);

  useEffect(() => {
    void hydrateProjects();
  }, [hydrateProjects]);

  useEffect(() => {
    setDraftName(globalBrand.name);
    setDraftAccent(globalBrand.accent);
    setDraftSecondary(globalBrand.secondary);
    setDraftLogo(globalBrand.customLogoDataUrl);
  }, [globalBrand]);

  const handleSelectSection = (sec: SettingsTabId) => {
    setActiveTab(sec);
    if (sec === 'all') {
      setSearchParams({});
    } else {
      setSearchParams({ section: sec });
    }
  };

  const handleSaveBrand = () => {
    updateGlobalBrand({
      name: draftName.trim() || 'My Brand',
      accent: draftAccent,
      secondary: draftSecondary,
      customLogoDataUrl: draftLogo,
      isConfigured: true,
    });
    setBrandSavedFlash(true);
    window.setTimeout(() => setBrandSavedFlash(false), 2200);
  };

  const handleResetBrand = () => {
    resetGlobalBrandToM2();
    setDraftName(DEFAULT_M2_BRAND.name);
    setDraftAccent(DEFAULT_M2_BRAND.accent);
    setDraftSecondary(DEFAULT_M2_BRAND.secondary);
    setDraftLogo('');
  };

  const handleUploadLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraftLogo(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const rec = importProjectJson(text);
      const saved = await importProjectRecord(rec);
      setImportStatus({ ok: true, text: `Imported "${saved.doc.title}" — opening Studio...` });
      navigate(`/studio/${saved.id}`);
    } catch (err) {
      setImportStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Could not parse project.json',
      });
    }
  };

  const configuredProviderCount = Object.values(byokProfiles).filter(
    (p) => p.apiKey.trim().length > 0
  ).length;

  const navItems: Array<{ id: SettingsTabId; label: string; badge?: string }> = [
    { id: 'all', label: 'All' },
    { id: 'workspace', label: 'Workspace' },
    { id: 'brand', label: 'My Brand' },
    {
      id: 'byok',
      label: 'BYOK AI Vault',
      badge: configuredProviderCount > 0 ? String(configuredProviderCount) : undefined,
    },
    {
      id: 'trash',
      label: 'Trash',
      badge: trashedProjects.length > 0 ? String(trashedProjects.length) : undefined,
    },
  ];

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'var(--m2m-bg-canvas)',
        color: 'var(--m2m-text-primary)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Clean Top Settings Header */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 25,
          background: 'var(--m2m-liquid-glass)',
          backdropFilter: 'blur(16px)',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          padding: '10px 16px',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
        }}
      >
        <button
          type="button"
          className="m2m-btn m2m-btn-ghost"
          style={{ padding: '0 10px', height: '36px' }}
          onClick={() => navigate('/projects')}
          aria-label="Back to Projects"
        >
          <ArrowLeft size={16} />
          <span>Back</span>
        </button>

        <BrandLogo alt="M2M Studio" style={{ height: '22px' }} />

        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
          <Settings size={15} style={{ color: 'var(--m2m-text-brand)', flexShrink: 0 }} />
          <span style={{ fontSize: '15px', fontWeight: 800, letterSpacing: '-0.02em' }}>
            Settings
          </span>
          <span
            className="m2m-badge m2m-mono"
            title={M2M_VERSION_TOOLTIP}
            style={{ fontSize: '10px' }}
          >
            M2 ENGINE {M2M_ENGINE_VERSION}
          </span>
        </div>

        <div style={{ flex: 1 }} />

        <button
          type="button"
          className="m2m-icon-btn"
          onClick={toggleTheme}
          aria-label="Toggle Light/Dark Studio Theme"
          title="Toggle Light/Dark Studio Theme"
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </header>

      {/* Sub-navigation section pills */}
      <div
        style={{
          borderBottom: '1px solid var(--m2m-border-subtle)',
          background: 'var(--m2m-bg-surface)',
          padding: '8px 16px',
          overflowX: 'auto',
        }}
      >
        <div
          style={{
            maxWidth: '960px',
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSection(item.id)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 'var(--m2m-radius-pill)',
                  border: `1px solid ${
                    active ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'
                  }`,
                  background: active ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-inset)',
                  color: active ? 'var(--m2m-text-primary)' : 'var(--m2m-text-secondary)',
                  fontWeight: active ? 700 : 600,
                  fontSize: 'var(--m2m-font-base)',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>{item.label}</span>
                {item.badge && (
                  <span className="m2m-badge m2m-mono" style={{ fontSize: '10px', padding: '1px 6px' }}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Settings Content */}
      <main
        style={{
          width: '100%',
          maxWidth: '960px',
          margin: '0 auto',
          padding: '22px 16px 64px',
          display: 'flex',
          flexDirection: 'column',
          gap: '22px',
        }}
      >
        {/* 0. APP UPDATE (first item — how an installed PWA pulls a new release) */}
        {(activeTab === 'all' || activeTab === 'workspace') && <AppUpdatePanel />}

        {/* 1. WORKSPACE, APPEARANCE & BACKUP */}
        {(activeTab === 'all' || activeTab === 'workspace') && (
          <section
            aria-label="Workspace Preferences"
            className="m2m-card"
            style={{
              padding: '20px',
              background: 'var(--m2m-bg-surface)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Sliders size={18} style={{ color: 'var(--m2m-text-brand)' }} />
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
                Workspace & Appearance
              </h2>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: '12px',
              }}
            >
              {/* Appearance Switcher */}
              <div
                style={{
                  padding: '14px',
                  borderRadius: 'var(--m2m-radius-md)',
                  background: 'var(--m2m-bg-inset)',
                  border: '1px solid var(--m2m-border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <span className="m2m-label">STUDIO THEME</span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className={theme === 'dark' ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'}
                    style={{ flex: 1 }}
                    onClick={() => setTheme('dark')}
                  >
                    <Moon size={14} /> Dark Cinema
                  </button>
                  <button
                    type="button"
                    className={theme === 'light' ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'}
                    style={{ flex: 1 }}
                    onClick={() => setTheme('light')}
                  >
                    <Sun size={14} /> Light Studio
                  </button>
                </div>
              </div>

              {/* Chrome Graphics & Performance Tier */}
              <div
                style={{
                  padding: '14px',
                  borderRadius: 'var(--m2m-radius-md)',
                  background: 'var(--m2m-bg-inset)',
                  border: '1px solid var(--m2m-border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span className="m2m-label">CHROME GRAPHICS TIER</span>
                  <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
                    ACTIVE: {resolvedPerfTier.toUpperCase()}
                  </span>
                </div>
                <div style={{ fontSize: '12px', color: 'var(--m2m-text-secondary)' }}>
                  Auto-adapts live Stage DPR, 3D mesh detail, shadows, and bloom so low-end Chrome laptops stay responsive. MP4 export stays full-fidelity.
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '6px' }}>
                  {(['auto', 'low', 'balanced', 'cinema'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className={perfPref === opt ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'}
                      style={{ fontSize: 'var(--m2m-font-md)', padding: '6px 4px', textTransform: 'capitalize' }}
                      onClick={() => {
                        setPerfPref(opt);
                        setChromePerfPreference(opt);
                      }}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Project Backup Import */}
              <div
                style={{
                  padding: '14px',
                  borderRadius: 'var(--m2m-radius-md)',
                  background: 'var(--m2m-bg-inset)',
                  border: '1px solid var(--m2m-border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '10px',
                }}
              >
                <div>
                  <span className="m2m-label">PROJECT BACKUP</span>
                  <div style={{ fontSize: '12px', color: 'var(--m2m-text-secondary)' }}>
                    Import any <span className="m2m-mono">.project.json</span> archive into your
                    local workspace.
                  </div>
                </div>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  style={{ display: 'none' }}
                  onChange={handleImportBackup}
                />
                <button
                  type="button"
                  className="m2m-btn"
                  onClick={() => importInputRef.current?.click()}
                >
                  <Upload size={14} /> Import Project JSON
                </button>
                {importStatus && (
                  <div
                    style={{
                      fontSize: 'var(--m2m-font-md)',
                      color: importStatus.ok ? 'var(--m2m-ok)' : 'var(--m2m-danger)',
                    }}
                  >
                    {importStatus.text}
                  </div>
                )}
              </div>
            </div>

            <div
              className="m2m-mono"
              style={{
                fontSize: '11px',
                color: 'var(--m2m-text-muted)',
                display: 'flex',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
                paddingTop: '6px',
                borderTop: '1px solid var(--m2m-border-subtle)',
              }}
            >
              <span>
                Active Projects: {projects.length} · In Trash: {trashedProjects.length} (auto-purges
                after {PROJECT_TRASH_RETENTION_DAYS} days)
              </span>
              <span>M2 ENGINE {M2M_ENGINE_VERSION}</span>
            </div>
          </section>
        )}

        {/* 2. MY BRAND KIT */}
        {(activeTab === 'all' || activeTab === 'brand') && (
          <section
            aria-label="My Brand Settings"
            className="m2m-card"
            style={{
              padding: '20px',
              background: 'var(--m2m-bg-surface)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Palette size={18} style={{ color: 'var(--m2m-text-brand)' }} />
                <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>My Brand Kit</h2>
                <span className="m2m-badge">Default Colours & Logo</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    width: '14px',
                    height: '14px',
                    borderRadius: '999px',
                    background: draftAccent,
                    border: '1px solid var(--m2m-border-strong)',
                  }}
                />
                <span
                  style={{
                    width: '14px',
                    height: '14px',
                    borderRadius: '999px',
                    background: draftSecondary,
                    border: '1px solid var(--m2m-border-strong)',
                  }}
                />
              </div>
            </div>

            <p
              style={{
                margin: 0,
                fontSize: 'var(--m2m-font-base)',
                color: 'var(--m2m-text-secondary)',
                lineHeight: 1.5,
              }}
            >
              Configure your studio brand identity once here. New blank films can automatically use
              your brand palette and custom corner mark, while showcase templates keep their curated
              looks unless you choose to apply My Brand.
            </p>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '14px',
              }}
            >
              <div>
                <span className="m2m-label">BRAND NAME</span>
                <input
                  type="text"
                  className="m2m-input"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="e.g. Acme Studio"
                />
              </div>

              <HexColorField
                label="PRIMARY ACCENT"
                value={draftAccent}
                onChange={setDraftAccent}
              />

              <HexColorField
                label="SECONDARY ACCENT"
                value={draftSecondary}
                onChange={setDraftSecondary}
              />
            </div>

            {/* Custom Brand Logo Upload */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--m2m-radius-md)',
                background: 'var(--m2m-bg-inset)',
                border: '1px solid var(--m2m-border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                {draftLogo ? (
                  <img
                    src={draftLogo}
                    alt="Custom Brand Logo"
                    style={{
                      height: '32px',
                      maxWidth: '96px',
                      objectFit: 'contain',
                      borderRadius: '6px',
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '8px',
                      background: 'var(--m2m-accent-soft)',
                      color: 'var(--m2m-text-brand)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Palette size={16} />
                  </div>
                )}
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 600 }}>Custom Brand Logo</div>
                  <div style={{ fontSize: 'var(--m2m-font-md)', color: 'var(--m2m-text-secondary)' }}>
                    {draftLogo
                      ? 'Custom logo active for My Brand projects'
                      : 'Optional PNG, SVG, or WebP mark'}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/svg+xml,image/webp,image/jpeg"
                  style={{ display: 'none' }}
                  onChange={handleUploadLogo}
                />
                <button
                  type="button"
                  className="m2m-btn"
                  onClick={() => logoInputRef.current?.click()}
                >
                  <Upload size={13} /> {draftLogo ? 'Replace Logo' : 'Upload Logo'}
                </button>
                {draftLogo && (
                  <button
                    type="button"
                    className="m2m-btn m2m-btn-ghost"
                    onClick={() => setDraftLogo('')}
                    aria-label="Clear custom logo"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
              }}
            >
              <button type="button" className="m2m-btn" onClick={handleResetBrand}>
                <RotateCcw size={13} /> Reset to M2 Default
              </button>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                {brandSavedFlash && (
                  <span
                    className="m2m-mono"
                    style={{ fontSize: '12px', color: 'var(--m2m-ok)', fontWeight: 600 }}
                  >
                    ✓ Brand Saved
                  </span>
                )}
                <button type="button" className="m2m-btn m2m-btn-primary" onClick={handleSaveBrand}>
                  <Check size={14} /> Save My Brand
                </button>
              </div>
            </div>
          </section>
        )}

        {/* 2. BYOK AI VAULT */}
        {(activeTab === 'all' || activeTab === 'byok') && (
          <section aria-label="BYOK AI Vault Settings">
            <ByokSettingsPanel embedded />
          </section>
        )}

        {/* 4. TRASH BIN (3-DAY AUTO-PURGE) */}
        {(activeTab === 'all' || activeTab === 'trash') && (
          <section aria-label="Trash Settings">
            <TrashBinSection />
          </section>
        )}
      </main>
    </div>
  );
};
