import React, { useMemo, useState } from 'react';
import { Activity, Check, Copy, Download, FileCode2, Film, ShieldAlert, X } from 'lucide-react';
import { serializeProjectJson, triggerJsonDownload } from '../export/projectJson';
import { useStudioStore } from '../store/studioStore';
import { resolvePixelDimensions } from '../types/motionDoc';

const APP_MILESTONE = 'M4-OpenUI-BYOK-Director';

export const ExportFlightModal: React.FC = () => {
  const isOpen = useStudioStore((s) => s.isExportModalOpen);
  const setOpen = useStudioStore((s) => s.setExportModalOpen);
  const activeProject = useStudioStore((s) => s.activeProject);
  const uiInteractionLog = useStudioStore((s) => s.uiInteractionLog);
  const renderDiagnostics = useStudioStore((s) => s.renderDiagnostics);
  const recordUIEvent = useStudioStore((s) => s.recordUIEvent);

  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [inspectorView, setInspectorView] = useState<'flight' | 'json'>('flight');
  const [copied, setCopied] = useState(false);

  const jsonPreview = useMemo(() => {
    if (!activeProject || !isOpen) return '';
    return serializeProjectJson({
      project: activeProject,
      includeDiagnostics,
      uiInteractionLog,
      renderDiagnostics,
      appMilestone: APP_MILESTONE,
    });
  }, [activeProject, isOpen, includeDiagnostics, uiInteractionLog, renderDiagnostics]);

  if (!isOpen || !activeProject) return null;

  const { doc } = activeProject;
  const dims = resolvePixelDimensions(doc.format.aspectRatio, doc.format.resolutionTier);
  const slug = doc.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  const handleDownloadJson = () => {
    recordUIEvent('export_project_json', { includeDiagnostics });
    const content = serializeProjectJson({
      project: activeProject,
      includeDiagnostics,
      uiInteractionLog: useStudioStore.getState().uiInteractionLog,
      renderDiagnostics,
      appMilestone: APP_MILESTONE,
    });
    triggerJsonDownload(`${slug || 'm2m-film'}.project.json`, content);
  };

  const handleCopyJson = async () => {
    await navigator.clipboard.writeText(jsonPreview);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const flightEntries = [...activeProject.aiFlightLog].reverse();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export Film & Flight-Recorder project.json"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        background: 'color-mix(in srgb, var(--m2m-bg-canvas) 78%, transparent)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={() => setOpen(false)}
    >
      <div
        className="m2m-card m2m-scroll"
        style={{
          width: '100%',
          maxWidth: '760px',
          maxHeight: '88dvh',
          overflowY: 'auto',
          padding: '22px',
          boxShadow: 'var(--m2m-shadow-floating)',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
              Export Studio Deliverables & AI Flight Recorder
            </h2>
            <div style={{ fontSize: '12px', color: 'var(--m2m-text-secondary)' }}>
              Core deliverables: Diagnostic <code className="m2m-mono">project.json</code> (M4 OpenUI Telemetry) & WebCodecs{' '}
              <code className="m2m-mono">.mp4</code> (M5)
            </div>
          </div>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            onClick={() => setOpen(false)}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* Two Core Export Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: '12px',
          }}
        >
          {/* Card 1: project.json Flight Recorder (LIVE NOW) */}
          <div
            style={{
              padding: '14px',
              borderRadius: 'var(--m2m-radius-md)',
              background: 'var(--m2m-bg-elevated)',
              border: '1px solid var(--m2m-accent)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '12px',
            }}
          >
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '6px',
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontWeight: 700,
                    fontSize: '14px',
                  }}
                >
                  <FileCode2 size={16} style={{ color: 'var(--m2m-accent)' }} /> project.json (Flight Recorder)
                </span>
                <span className="m2m-badge" style={{ color: 'var(--m2m-ok)' }}>
                  LIVE · M4
                </span>
              </div>
              <p
                style={{
                  margin: 0,
                  fontSize: '12px',
                  color: 'var(--m2m-text-secondary)',
                  lineHeight: 1.45,
                }}
              >
                Full <code className="m2m-mono">MotionDoc</code>, <code className="m2m-mono">blueprint</code>,{' '}
                <code className="m2m-mono">rail</code> OpenUI cards, UI trail ({uiInteractionLog.length} events), and{' '}
                <code className="m2m-mono">aiFlightLog</code> ({activeProject.aiFlightLog.length} turns) with{' '}
                <code className="m2m-mono">redactSecrets()</code>.
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '12px',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={includeDiagnostics}
                  onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                />
                <span>Include Flight-Recorder Diagnostics &amp; aiFlightLog</span>
              </label>

              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="m2m-btn m2m-btn-primary"
                  style={{ flex: 1 }}
                  onClick={handleDownloadJson}
                >
                  <Download size={14} /> Download .json
                </button>
                <button type="button" className="m2m-btn" onClick={handleCopyJson}>
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Card 2: Real .mp4 Video Render (Milestone 5 Spec Verified) */}
          <div
            style={{
              padding: '14px',
              borderRadius: 'var(--m2m-radius-md)',
              background: 'var(--m2m-bg-inset)',
              border: '1px solid var(--m2m-border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '12px',
            }}
          >
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '6px',
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontWeight: 700,
                    fontSize: '14px',
                  }}
                >
                  <Film size={16} style={{ color: 'var(--m2m-accent-2)' }} /> Real .mp4 Video Export
                </span>
                <span className="m2m-badge m2m-mono">M5 PIPELINE</span>
              </div>
              <p
                style={{
                  margin: 0,
                  fontSize: '12px',
                  color: 'var(--m2m-text-secondary)',
                  lineHeight: 1.45,
                }}
              >
                Target pre-verified: <strong>{dims.width}×{dims.height}</strong> ({doc.format.aspectRatio} ·{' '}
                {doc.format.fps}fps) even-pixel H.264 <code className="m2m-mono">avc1.640028</code> + AAC{' '}
                <code className="m2m-mono">mp4-muxer</code> with 12-subframe 180° shutter motion blur.
              </p>
            </div>

            <div
              style={{
                fontSize: '11px',
                color: 'var(--m2m-text-muted)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <ShieldAlert size={13} style={{ color: 'var(--m2m-ok)' }} />
              <span>Even-pixel &amp; audio-sync metadata wired into MotionDoc</span>
            </div>
          </div>
        </div>

        {/* Toggle between AI Flight X-Ray Telemetry and Full JSON Preview */}
        <div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '8px',
              gap: '8px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                className={`m2m-btn ${inspectorView === 'flight' ? 'm2m-btn-primary' : ''}`}
                style={{ height: '26px', padding: '0 10px', fontSize: '11px' }}
                onClick={() => setInspectorView('flight')}
              >
                <Activity size={12} /> aiFlightLog X-Ray ({flightEntries.length})
              </button>
              <button
                type="button"
                className={`m2m-btn ${inspectorView === 'json' ? 'm2m-btn-primary' : ''}`}
                style={{ height: '26px', padding: '0 10px', fontSize: '11px' }}
                onClick={() => setInspectorView('json')}
              >
                <FileCode2 size={12} /> Raw project.json ({Math.round(jsonPreview.length / 1024)} KB)
              </button>
            </div>
            <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-ok)' }}>
              redactSecrets() active
            </span>
          </div>

          {inspectorView === 'flight' ? (
            <div
              className="m2m-scroll"
              style={{
                maxHeight: '240px',
                overflowY: 'auto',
                padding: '10px',
                borderRadius: 'var(--m2m-radius-md)',
                background: 'var(--m2m-bg-inset)',
                border: '1px solid var(--m2m-border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              {flightEntries.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--m2m-text-muted)', padding: '8px' }}>
                  No AI Co-Director turns recorded in this project yet. Run a Storyboard, Stage Patch, or AI Backdrop to inspect live OpenUI telemetry!
                </div>
              ) : (
                flightEntries.map((f) => (
                  <div
                    key={f.turnId}
                    style={{
                      padding: '9px 11px',
                      borderRadius: 'var(--m2m-radius-sm)',
                      background: 'var(--m2m-bg-surface)',
                      border: '1px solid var(--m2m-border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '5px',
                      fontSize: '11.5px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '8px',
                        flexWrap: 'wrap',
                        fontFamily: 'var(--m2m-font-mono)',
                      }}
                    >
                      <span style={{ color: 'var(--m2m-text-brand)', fontWeight: 700 }}>
                        [{f.phase.toUpperCase()}] {f.provider} · {f.model}
                      </span>
                      <span style={{ color: 'var(--m2m-text-muted)' }}>
                        HTTP {f.httpStatus ?? 'ERR'} · TTFT {f.timing.ttftMs ?? '—'}ms · Total{' '}
                        {f.timing.totalMs}ms · {f.timing.streamChunks} chunks
                      </span>
                    </div>

                    {f.openUiParse && (
                      <div style={{ fontSize: '11px', color: 'var(--m2m-text-secondary)' }}>
                        OpenUI: <strong>{f.openUiParse.validStatements}</strong> statements
                        {f.usage?.reasoningCharsStripped
                          ? ` · stripped ${f.usage.reasoningCharsStripped} <think> chars`
                          : ''}
                        {f.linterReactions?.autoHealed.length
                          ? ` · auto-healed ${f.linterReactions.autoHealed.length}`
                          : ''}
                        {f.linterReactions?.rejectedOps.length
                          ? ` · protected ${f.linterReactions.rejectedOps.length} lock(s)`
                          : ''}
                      </div>
                    )}

                    {f.error && (
                      <div style={{ fontSize: '11px', color: 'var(--m2m-danger)' }}>
                        Error ({f.error.code}): {f.error.message}
                      </div>
                    )}

                    {f.rawModelOutput && (
                      <pre
                        className="m2m-mono"
                        style={{
                          margin: 0,
                          maxHeight: '84px',
                          overflow: 'auto',
                          padding: '6px 8px',
                          borderRadius: 'var(--m2m-radius-xs)',
                          background: 'var(--m2m-bg-inset)',
                          fontSize: '10.5px',
                          color: 'var(--m2m-text-muted)',
                        }}
                      >
                        {f.rawModelOutput}
                      </pre>
                    )}
                  </div>
                ))
              )}
            </div>
          ) : (
            <pre
              className="m2m-scroll m2m-mono"
              style={{
                margin: 0,
                maxHeight: '240px',
                overflow: 'auto',
                padding: '12px',
                borderRadius: 'var(--m2m-radius-md)',
                background: 'var(--m2m-bg-inset)',
                border: '1px solid var(--m2m-border-subtle)',
                fontSize: '11px',
                lineHeight: 1.45,
                color: 'var(--m2m-text-secondary)',
              }}
            >
              {jsonPreview}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};
