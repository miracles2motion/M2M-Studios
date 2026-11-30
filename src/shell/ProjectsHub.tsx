import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Copy,
  Download,
  FolderOpen,
  KeyRound,
  Moon,
  Palette,
  Plus,
  Sparkles,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { STARTER_TEMPLATES } from '../data/starterProjects';
import { importProjectJson, serializeProjectJson, triggerJsonDownload } from '../export/projectJson';
import { MiniStageThumbnail } from '../stage/MiniStageThumbnail';
import { useStudioStore } from '../store/studioStore';
import { resolvePixelDimensions, type ProjectRecord } from '../types/motionDoc';
import { M2M_ENGINE_VERSION, M2M_VERSION_TOOLTIP } from '../version';
import { BrandSetupModal } from './BrandSetupModal';
import { ProviderSettingsModal } from './ProviderSettingsModal';

export const ProjectsHub: React.FC = () => {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [showAllStarters, setShowAllStarters] = useState(false);

  const theme = useStudioStore((s) => s.theme);
  const toggleTheme = useStudioStore((s) => s.toggleTheme);
  const projects = useStudioStore((s) => s.projects);
  const hydrateProjects = useStudioStore((s) => s.hydrateProjects);
  const claimOrOpenTemplate = useStudioStore((s) => s.claimOrOpenTemplate);
  const duplicateProjectById = useStudioStore((s) => s.duplicateProjectById);
  const deleteProjectById = useStudioStore((s) => s.deleteProjectById);
  const importProjectRecord = useStudioStore((s) => s.importProjectRecord);
  const setProviderModalOpen = useStudioStore((s) => s.setProviderModalOpen);
  const setBrandModalState = useStudioStore((s) => s.setBrandModalState);
  const globalBrand = useStudioStore((s) => s.globalBrand);
  const byok = useStudioStore((s) => s.byok);
  const uiInteractionLog = useStudioStore((s) => s.uiInteractionLog);
  const renderDiagnostics = useStudioStore((s) => s.renderDiagnostics);

  useEffect(() => {
    void hydrateProjects();
  }, [hydrateProjects]);

  // Hide starter templates that the user has already added into `Your Projects` (no duplicate clutter!)
  const unclaimedTemplates = useMemo(() => {
    if (showAllStarters) return STARTER_TEMPLATES;
    const claimedIds = new Set(
      projects.flatMap((p) => [p.sourceTemplateId, p.doc.templateId].filter(Boolean) as string[])
    );
    return STARTER_TEMPLATES.filter((t) => !claimedIds.has(t.id));
  }, [projects, showAllStarters]);

  const handleNewBlankFilm = () => {
    setBrandModalState({ mode: 'newBlank' });
  };

  const handleUseTemplate = async (templateId: string) => {
    const existing = projects.find(
      (p) => p.sourceTemplateId === templateId || p.doc.templateId === templateId
    );
    if (existing) {
      const opened = await claimOrOpenTemplate(templateId);
      navigate(`/studio/${opened.id}`);
      return;
    }
    setBrandModalState({ mode: 'claimTemplate', templateId });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setImportError(null);
      const text = await file.text();
      const rec = importProjectJson(text);
      const saved = await importProjectRecord(rec);
      navigate(`/studio/${saved.id}`);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not parse project.json');
    }
  };

  const handleQuickExportJson = (proj: ProjectRecord) => {
    const content = serializeProjectJson({
      project: proj,
      includeDiagnostics: true,
      uiInteractionLog,
      renderDiagnostics,
      appMilestone: 'M2-FreeformStage-Components-32Grounds-13Transitions',
    });
    const slug = proj.doc.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    triggerJsonDownload(`${slug || 'm2m-film'}.project.json`, content);
  };

  const hasKey = byok.apiKey.trim().length > 0;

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
      {/* Clean Balanced Responsive Top Header */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 20,
          background: 'var(--m2m-liquid-glass)',
          backdropFilter: 'blur(16px)',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          padding: '12px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <img
            src="/brands/m2/logo-gradient.png"
            alt="M2M Studio"
            style={{ height: '26px', width: 'auto', objectFit: 'contain' }}
          />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
              <span style={{ fontSize: '15.5px', fontWeight: 800, letterSpacing: '-0.02em' }}>M2M Studio</span>
              <span
                className="m2m-badge m2m-mono"
                title={M2M_VERSION_TOOLTIP}
                aria-label={`M2 Engine ${M2M_ENGINE_VERSION}`}
              >
                M2 ENGINE {M2M_ENGINE_VERSION}
              </span>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={handleImportFile}
          />

          <button type="button" className="m2m-btn" onClick={() => fileInputRef.current?.click()} title="Import project.json">
            <Upload size={14} /> <span>Import</span>
          </button>

          <button
            type="button"
            className="m2m-btn"
            onClick={() => setBrandModalState({ mode: 'globalSettings' })}
            title="Create or edit your default Global Brand Colours"
          >
            <Palette size={14} style={{ color: 'var(--m2m-text-brand)' }} />
            <span>My Brand</span>
            <span
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '999px',
                background: globalBrand.accent,
                border: '1px solid var(--m2m-border-strong)',
              }}
            />
          </button>

          <button type="button" className="m2m-btn" onClick={() => setProviderModalOpen(true)}>
            <KeyRound size={14} style={{ color: hasKey ? 'var(--m2m-ok)' : 'var(--m2m-text-muted)' }} />
            <span>{hasKey ? `BYOK (${byok.providerId})` : 'BYOK Vault'}</span>
          </button>

          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ padding: '0 8px' }}
            onClick={toggleTheme}
            aria-label="Toggle Light/Dark Studio Theme"
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>

          <button type="button" className="m2m-btn m2m-btn-primary" onClick={() => void handleNewBlankFilm()}>
            <Plus size={15} /> New Motion Film
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main
        style={{
          width: '100%',
          maxWidth: '1260px',
          margin: '0 auto',
          padding: '24px 20px 56px',
          display: 'flex',
          flexDirection: 'column',
          gap: '32px',
        }}
      >
        {importError && (
          <div
            style={{
              padding: '12px 16px',
              borderRadius: 'var(--m2m-radius-md)',
              border: '1px solid var(--m2m-danger)',
              background: 'var(--m2m-bg-surface)',
              color: 'var(--m2m-danger)',
              fontSize: '13px',
            }}
          >
            Import failed: {importError}
          </div>
        )}

        {/* Section 1: Your Saved IndexedDB Workspace Projects (Primary Focus!) */}
        <section>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '12px',
              gap: '10px',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <span className="m2m-label">LOCAL INDEXEDDB WORKSPACE</span>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, letterSpacing: '-0.02em' }}>
                Your Projects ({projects.length})
              </h2>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(285px, 1fr))',
              gap: '14px',
            }}
          >
            {/* Dedicated Blank Canvas Quick-Start Card */}
            <button
              type="button"
              onClick={() => void handleNewBlankFilm()}
              className="m2m-card"
              style={{
                padding: '18px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '10px',
                minHeight: '260px',
                border: '1.5px dashed var(--m2m-border-strong)',
                background: 'var(--m2m-bg-inset)',
                color: 'var(--m2m-text-primary)',
                cursor: 'pointer',
                textAlign: 'center',
              }}
            >
              <div
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '50%',
                  background: 'var(--m2m-accent-soft)',
                  color: 'var(--m2m-text-brand)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Plus size={22} />
              </div>
              <div style={{ fontSize: '15px', fontWeight: 700 }}>Start Blank Canvas</div>
              <div style={{ fontSize: '12px', color: 'var(--m2m-text-secondary)', maxWidth: '210px', lineHeight: 1.45 }}>
                Empty stage — place text, numbers, shapes, and widgets freely anywhere on screen.
              </div>
            </button>

            {projects.map((proj) => {
              const totalSec = proj.doc.beats.reduce((acc, b) => acc + b.durationSec, 0);
              const dims = resolvePixelDimensions(proj.doc.format.aspectRatio, proj.doc.format.resolutionTier);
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
                    background: 'var(--m2m-bg-surface)',
                  }}
                >
                  <MiniStageThumbnail doc={proj.doc} heightPx={248} />

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                      <span className="m2m-badge m2m-mono">
                        {proj.doc.format.aspectRatio} · {proj.doc.format.fps}fps
                      </span>
                      <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>
                        {proj.doc.beats.length} {proj.doc.beats.length === 1 ? 'beat' : 'beats'} · {totalSec.toFixed(1)}s
                      </span>
                    </div>

                    <h3 style={{ margin: '0 0 3px', fontSize: '15px', fontWeight: 700 }}>{proj.doc.title}</h3>
                    <div className="m2m-mono" style={{ fontSize: '10.5px', color: 'var(--m2m-text-secondary)' }}>
                      {dims.width}×{dims.height} · {proj.doc.background.preset}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="m2m-btn m2m-btn-primary"
                      style={{ flex: 1 }}
                      onClick={() => navigate(`/studio/${proj.id}`)}
                    >
                      <FolderOpen size={14} /> Open
                    </button>

                    <button
                      type="button"
                      className="m2m-btn"
                      onClick={() => handleQuickExportJson(proj)}
                      title="Export project.json with Flight Recorder"
                    >
                      <Download size={14} />
                    </button>

                    <button
                      type="button"
                      className="m2m-btn"
                      onClick={() => void duplicateProjectById(proj.id)}
                      title="Duplicate Project"
                    >
                      <Copy size={14} />
                    </button>

                    <button
                      type="button"
                      className="m2m-btn"
                      onClick={() => void deleteProjectById(proj.id)}
                      title="Delete Project"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 2: Unclaimed Starter Showcase Templates (Auto-hidden once added!) */}
        <section>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
            <div>
              <span className="m2m-label">OPTIONAL SHOWCASE STARTERS (HOVER OR TAP PREVIEW)</span>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, letterSpacing: '-0.02em' }}>
                Starter Templates ({unclaimedTemplates.length} Available)
              </h2>
            </div>

            {unclaimedTemplates.length < STARTER_TEMPLATES.length && (
              <button
                type="button"
                className="m2m-btn m2m-btn-ghost"
                style={{ fontSize: '11.5px' }}
                onClick={() => setShowAllStarters((v) => !v)}
              >
                {showAllStarters ? 'Hide Added Starters' : 'Show All Starters'}
              </button>
            )}
          </div>

          {unclaimedTemplates.length === 0 ? (
            <div
              style={{
                padding: '16px',
                borderRadius: 'var(--m2m-radius-md)',
                background: 'var(--m2m-bg-surface)',
                border: '1px solid var(--m2m-border-subtle)',
                fontSize: '12.5px',
                color: 'var(--m2m-text-secondary)',
              }}
            >
              All starter templates are already in <strong>Your Projects</strong> above.
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                gap: '14px',
              }}
            >
              {unclaimedTemplates.map((tpl) => {
                const dims = resolvePixelDimensions(tpl.doc.format.aspectRatio, tpl.doc.format.resolutionTier);
                return (
                  <div
                    key={tpl.id}
                    className="m2m-card"
                    style={{
                      padding: '14px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '12px',
                    }}
                  >
                    <MiniStageThumbnail doc={tpl.doc} heightPx={248} />

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                        <span className="m2m-badge m2m-mono">
                          {tpl.doc.format.aspectRatio} · {dims.width}×{dims.height}
                        </span>
                        <span className="m2m-mono" style={{ fontSize: '10.5px', color: 'var(--m2m-accent-2)' }}>
                          {tpl.doc.typography.archetype}
                        </span>
                      </div>
                      <h3 style={{ margin: '0 0 4px', fontSize: '15px', fontWeight: 700 }}>{tpl.label}</h3>
                      <p style={{ margin: 0, fontSize: '12px', color: 'var(--m2m-text-secondary)', lineHeight: 1.4 }}>
                        {tpl.tagline}
                      </p>
                    </div>

                    <button
                      type="button"
                      className="m2m-btn"
                      style={{ width: '100%' }}
                      onClick={() => void handleUseTemplate(tpl.id)}
                    >
                      <Sparkles size={13} /> Use Template
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <ProviderSettingsModal />
      <BrandSetupModal onProjectCreated={(id) => navigate(`/studio/${id}`)} />
    </div>
  );
};
