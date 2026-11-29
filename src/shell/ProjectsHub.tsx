import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Copy,
  Download,
  FolderOpen,
  KeyRound,
  Moon,
  Plus,
  Sparkles,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { STARTER_TEMPLATES } from '../data/starterProjects';
import { importProjectJson, serializeProjectJson, triggerJsonDownload } from '../export/projectJson';
import { useStudioStore } from '../store/studioStore';
import { resolvePixelDimensions, type ProjectRecord } from '../types/motionDoc';
import { ProviderSettingsModal } from './ProviderSettingsModal';

export const ProjectsHub: React.FC = () => {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const theme = useStudioStore((s) => s.theme);
  const toggleTheme = useStudioStore((s) => s.toggleTheme);
  const projects = useStudioStore((s) => s.projects);
  const hydrateProjects = useStudioStore((s) => s.hydrateProjects);
  const createNewProject = useStudioStore((s) => s.createNewProject);
  const duplicateProjectById = useStudioStore((s) => s.duplicateProjectById);
  const deleteProjectById = useStudioStore((s) => s.deleteProjectById);
  const importProjectRecord = useStudioStore((s) => s.importProjectRecord);
  const setProviderModalOpen = useStudioStore((s) => s.setProviderModalOpen);
  const byok = useStudioStore((s) => s.byok);
  const uiInteractionLog = useStudioStore((s) => s.uiInteractionLog);
  const renderDiagnostics = useStudioStore((s) => s.renderDiagnostics);

  useEffect(() => {
    void hydrateProjects();
  }, [hydrateProjects]);

  const handleLaunchTemplate = async (templateId: string) => {
    const created = await createNewProject(templateId);
    navigate(`/studio/${created.id}`);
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
      appMilestone: 'M1-Foundation-Shell-FlightRecorder',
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
      {/* Hub Top Navigation */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 20,
          background: 'var(--m2m-liquid-glass)',
          backdropFilter: 'blur(16px)',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          padding: '12px 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <img
            src="/brands/m2/logo-gradient.png"
            alt="M2M Studio"
            style={{ height: '28px', width: 'auto', objectFit: 'contain' }}
          />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '16px', fontWeight: 800, letterSpacing: '-0.02em' }}>M2M Studio</span>
              <span className="m2m-badge m2m-mono">M1 PREVIEW</span>
            </div>
            <div style={{ fontSize: '11.5px', color: 'var(--m2m-text-secondary)' }}>
              Projects Hub · Motion Explainer Engine & Flight Recorder
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={handleImportFile}
          />

          <button type="button" className="m2m-btn" onClick={() => fileInputRef.current?.click()}>
            <Upload size={14} /> Import project.json
          </button>

          <button type="button" className="m2m-btn" onClick={() => setProviderModalOpen(true)}>
            <KeyRound size={14} style={{ color: hasKey ? 'var(--m2m-ok)' : 'var(--m2m-text-muted)' }} />
            <span>{hasKey ? `BYOK (${byok.providerId})` : 'BYOK Vault'}</span>
          </button>

          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            onClick={toggleTheme}
            aria-label="Toggle Light/Dark Studio Theme"
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>

          <button
            type="button"
            className="m2m-btn m2m-btn-primary"
            onClick={() => handleLaunchTemplate(STARTER_TEMPLATES[0].id)}
          >
            <Plus size={15} /> New Motion Film
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main
        style={{
          width: '100%',
          maxWidth: '1240px',
          margin: '0 auto',
          padding: '28px 24px 56px',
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

        {/* Section 1: Starter Templates across the Render Spectrum */}
        <section>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
            <div>
              <span className="m2m-label">START FROM A DIRECTED ARCHETYPE</span>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, letterSpacing: '-0.02em' }}>
                Motion Spectrum Templates
              </h2>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
              gap: '14px',
            }}
          >
            {STARTER_TEMPLATES.map((tpl) => {
              const dims = resolvePixelDimensions(tpl.doc.format.aspectRatio, tpl.doc.format.resolutionTier);
              return (
                <div
                  key={tpl.id}
                  className="m2m-card"
                  style={{
                    padding: '18px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '14px',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <span className="m2m-badge m2m-mono">
                        {tpl.doc.format.aspectRatio} · {dims.width}×{dims.height}
                      </span>
                      <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-accent-2)' }}>
                        {tpl.doc.renderMode}
                      </span>
                    </div>
                    <h3 style={{ margin: '0 0 6px', fontSize: '15.5px', fontWeight: 700 }}>{tpl.label}</h3>
                    <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--m2m-text-secondary)', lineHeight: 1.45 }}>
                      {tpl.tagline}
                    </p>
                  </div>

                  <button
                    type="button"
                    className="m2m-btn m2m-btn-primary"
                    style={{ width: '100%' }}
                    onClick={() => handleLaunchTemplate(tpl.id)}
                  >
                    <Sparkles size={14} /> Open in Studio
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 2: Saved IndexedDB Projects */}
        <section>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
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
              gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
              gap: '14px',
            }}
          >
            {projects.map((proj) => {
              const totalSec = proj.doc.beats.reduce((acc, b) => acc + b.durationSec, 0);
              const dims = resolvePixelDimensions(proj.doc.format.aspectRatio, proj.doc.format.resolutionTier);
              return (
                <div
                  key={proj.id}
                  className="m2m-card"
                  style={{
                    padding: '18px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '14px',
                    background: 'var(--m2m-bg-surface)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <span className="m2m-badge m2m-mono">
                        {proj.doc.format.aspectRatio} · {proj.doc.format.fps}fps
                      </span>
                      <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>
                        {proj.doc.beats.length} beats · {totalSec.toFixed(1)}s
                      </span>
                    </div>

                    <h3 style={{ margin: '0 0 4px', fontSize: '16px', fontWeight: 700 }}>{proj.doc.title}</h3>
                    <div className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-secondary)' }}>
                      {dims.width}×{dims.height} · {proj.doc.renderMode} · {proj.doc.background.stageMood}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="m2m-btn m2m-btn-primary"
                      style={{ flex: 1 }}
                      onClick={() => navigate(`/studio/${proj.id}`)}
                    >
                      <FolderOpen size={14} /> Open Studio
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

                    {projects.length > 1 && (
                      <button
                        type="button"
                        className="m2m-btn"
                        onClick={() => void deleteProjectById(proj.id)}
                        title="Delete Project"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <ProviderSettingsModal />
    </div>
  );
};
