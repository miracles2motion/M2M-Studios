import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  Images,
  LayoutGrid,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  downloadIndividualBeatSlides,
  exportBeatSlidesDeliverable,
  exportStoryboardSheetPng,
  renderStoryboardColumns,
  type StoryboardBeatColumn,
  type StoryboardDensity,
} from '../export/storyboardExport';
import { triggerBlobDownload } from '../export/videoExportEngine';
import { useStudioStore } from '../store/studioStore';

export interface StoryboardModalProps {
  open: boolean;
  onClose: () => void;
}

export const StoryboardModal: React.FC<StoryboardModalProps> = ({ open, onClose }) => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const setPlaying = useStudioStore((s) => s.setPlaying);
  const selectBeat = useStudioStore((s) => s.selectBeat);
  const seekTo = useStudioStore((s) => s.seekTo);

  const [density, setDensity] = useState<StoryboardDensity>('3-frame');
  const [columns, setColumns] = useState<StoryboardBeatColumn[]>([]);
  const [loading, setLoading] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exportingKind, setExportingKind] = useState<'none' | 'sheet' | 'slides-zip' | 'slides-png'>('none');

  const abortRef = useRef<AbortController | null>(null);

  const buildBoard = useCallback(async () => {
    if (!activeProject) return;
    // Gate G2: hydrate refs, then read the LIVE record for the render.
    await useStudioStore.getState().ensureActiveProjectHydrated();
    const proj = useStudioStore.getState().activeProject ?? activeProject;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setErrorMsg(null);
    setProgressPct(4);
    setProgressMsg('Rendering storyboard frames…');
    try {
      const rendered = await renderStoryboardColumns(proj.doc, {
        density,
        maxThumbEdge: 380,
        signal: controller.signal,
        onProgress: (pct, msg) => {
          setProgressPct(pct);
          setProgressMsg(msg);
        },
      });
      if (!controller.signal.aborted) {
        setColumns(rendered);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to render storyboard.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [activeProject, density]);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      return;
    }
    setPlaying(false);
    void buildBoard();
    return () => {
      abortRef.current?.abort();
    };
  }, [open, buildBoard, setPlaying]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !activeProject) return null;

  const { doc } = activeProject;
  const totalSec = doc.beats.reduce((sum, b) => sum + b.durationSec, 0);

  const handleJumpToFrame = (beatId: string, timeSec: number) => {
    selectBeat(beatId);
    seekTo(timeSec);
    onClose();
  };

  const handleExportSheet = async () => {
    if (exportingKind !== 'none') return;
    setExportingKind('sheet');
    setErrorMsg(null);
    try {
      const result = await exportStoryboardSheetPng(doc, {
        density,
        onProgress: (pct, msg) => {
          setProgressPct(pct);
          setProgressMsg(msg);
        },
      });
      triggerBlobDownload(result.filename, result.blob);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export storyboard PNG.');
    } finally {
      setExportingKind('none');
    }
  };

  const handleExportSlides = async (mode: 'zip' | 'individual') => {
    if (exportingKind !== 'none') return;
    setExportingKind(mode === 'zip' ? 'slides-zip' : 'slides-png');
    setErrorMsg(null);
    try {
      const result = await exportBeatSlidesDeliverable(doc, {
        resolutionTier: doc.format.resolutionTier ?? '1080p',
        onProgress: (pct, msg) => {
          setProgressPct(pct);
          setProgressMsg(msg);
        },
      });
      if (result.slideCount === 1 || mode === 'zip') {
        triggerBlobDownload(result.filename, result.blob);
      } else {
        await downloadIndividualBeatSlides(result.slides);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export beat slides.');
    } finally {
      setExportingKind('none');
    }
  };

  const handleDownloadSingleSlide = (col: StoryboardBeatColumn) => {
    const settledFrame = col.frames[col.frames.length - 1];
    if (!settledFrame) return;
    const link = document.createElement('a');
    link.href = settledFrame.dataUrl;
    link.download = `slide-${String(col.beatIndex + 1).padStart(2, '0')}-${col.role}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return createPortal(
    <div
      className="m2m-modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
        background: 'var(--m2m-cinema-mat)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Visual Storyboard"
    >
      {/* Top Studio Storyboard Header */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          padding: '12px 18px',
          background: 'var(--m2m-bg-surface)',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          <LayoutGrid size={17} style={{ color: 'var(--m2m-brand)', flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--m2m-text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {doc.title || 'Untitled Storyboard'}
            </div>
            <div className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>
              {doc.beats.length} beat{doc.beats.length === 1 ? '' : 's'} · {doc.format.aspectRatio} · {totalSec.toFixed(1)}s · Click any frame to jump
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {/* Density Toggle: 1 Frame (Slides) vs 3 Frames (Motion Progression) */}
          <div
            style={{
              display: 'inline-flex',
              padding: '2px',
              borderRadius: 'var(--m2m-radius-sm)',
              background: 'var(--m2m-bg-inset)',
              border: '1px solid var(--m2m-border-subtle)',
            }}
          >
            <button
              type="button"
              className={`m2m-btn ${density === '1-frame' ? 'm2m-btn-brand' : 'm2m-btn-ghost'}`}
              style={{ padding: '4px 9px', fontSize: '11px' }}
              onClick={() => setDensity('1-frame')}
              disabled={loading || exportingKind !== 'none'}
            >
              1 Frame / Beat
            </button>
            <button
              type="button"
              className={`m2m-btn ${density === '3-frame' ? 'm2m-btn-brand' : 'm2m-btn-ghost'}`}
              style={{ padding: '4px 9px', fontSize: '11px' }}
              onClick={() => setDensity('3-frame')}
              disabled={loading || exportingKind !== 'none'}
            >
              3 Frames / Beat
            </button>
          </div>

          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ padding: '5px 8px', fontSize: 'var(--m2m-font-md)' }}
            onClick={() => void buildBoard()}
            disabled={loading || exportingKind !== 'none'}
            title="Re-render storyboard frames"
          >
            <RefreshCw size={13} />
          </button>

          <button
            type="button"
            className="m2m-btn"
            style={{ padding: '5px 10px', fontSize: 'var(--m2m-font-md)' }}
            onClick={() => void handleExportSlides(doc.beats.length === 1 ? 'individual' : 'zip')}
            disabled={loading || exportingKind !== 'none'}
            title={
              doc.beats.length === 1
                ? 'Download 1 PNG slide'
                : `Download all ${doc.beats.length} beat slides as PNGs (.zip)`
            }
          >
            {exportingKind === 'slides-zip' || exportingKind === 'slides-png' ? (
              <Loader2 size={13} className="m2m-spin" />
            ) : (
              <Images size={13} />
            )}
            <span>
              {doc.beats.length === 1 ? 'Export Slide PNG' : `Export ${doc.beats.length} Slides`}
            </span>
          </button>

          <button
            type="button"
            className="m2m-btn m2m-btn-brand"
            style={{ padding: '5px 11px', fontSize: 'var(--m2m-font-md)' }}
            onClick={() => void handleExportSheet()}
            disabled={loading || exportingKind !== 'none'}
            title="Export the entire multi-column Storyboard as a single high-res PNG"
          >
            {exportingKind === 'sheet' ? (
              <Loader2 size={13} className="m2m-spin" />
            ) : (
              <Download size={13} />
            )}
            <span>Export Storyboard PNG</span>
          </button>

          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ padding: '5px 7px' }}
            onClick={onClose}
            aria-label="Close Storyboard"
          >
            <X size={16} />
          </button>
        </div>
      </header>

      {/* Progress / Error Strip */}
      {(loading || exportingKind !== 'none' || errorMsg) && (
        <div
          style={{
            padding: '8px 18px',
            background: 'var(--m2m-bg-elevated)',
            borderBottom: '1px solid var(--m2m-border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            fontSize: '12px',
            flexShrink: 0,
          }}
        >
          {errorMsg ? (
            <span style={{ color: 'var(--m2m-danger)' }}>{errorMsg}</span>
          ) : (
            <>
              <span style={{ color: 'var(--m2m-text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <Loader2 size={13} className="m2m-spin" />
                {progressMsg || 'Rendering…'}
              </span>
              <span className="m2m-mono" style={{ color: 'var(--m2m-text-primary)', fontWeight: 600 }}>
                {progressPct}%
              </span>
            </>
          )}
        </div>
      )}

      {/* Multi-Column Production Storyboard Canvas (Allo-style) */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          padding: '28px 24px 40px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '18px',
            width: 'max-content',
            minWidth: '100%',
            justifyContent: columns.length <= 5 ? 'center' : 'flex-start',
          }}
        >
          {columns.map((col) => (
            <section
              key={col.beatId}
              style={{
                width: doc.format.aspectRatio === '9:16' ? '200px' : '272px',
                flexShrink: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              {/* Top Script / Beat Header Bar */}
              <div
                style={{
                  background: 'var(--m2m-text-primary)',
                  color: 'var(--m2m-bg-base)',
                  borderRadius: 'var(--m2m-radius-xs)',
                  padding: '7px 10px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <span
                  className="m2m-mono"
                  style={{
                    fontSize: '10px',
                    fontWeight: 700,
                    opacity: 0.65,
                    flexShrink: 0,
                  }}
                >
                  {String(col.beatIndex + 1).padStart(2, '0')} · {col.role.toUpperCase()}
                </span>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    minWidth: 0,
                  }}
                  title={col.scriptLine}
                >
                  {col.scriptLine}
                </span>
              </div>

              {/* Dark Sub-Header Strip */}
              <div
                style={{
                  background: 'var(--m2m-bg-surface)',
                  border: '1px solid var(--m2m-border-subtle)',
                  borderRadius: 'var(--m2m-radius-xs)',
                  padding: '5px 9px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px',
                }}
              >
                <span
                  className="m2m-mono"
                  style={{
                    fontSize: '10px',
                    color: 'var(--m2m-text-muted)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {col.durationSec.toFixed(1)}s · {col.subLabel}
                </span>
                <button
                  type="button"
                  className="m2m-btn m2m-btn-ghost"
                  style={{ padding: '2px 5px', fontSize: '10px', flexShrink: 0 }}
                  onClick={() => handleDownloadSingleSlide(col)}
                  title={`Download Beat ${col.beatIndex + 1} as PNG`}
                >
                  <Download size={11} />
                </button>
              </div>

              {/* Vertical Stack of Beat Frames */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {col.frames.map((frame) => (
                  <button
                    key={`${col.beatId}-${frame.label}`}
                    type="button"
                    onClick={() => handleJumpToFrame(col.beatId, frame.timeSec)}
                    style={{
                      position: 'relative',
                      padding: 0,
                      border: '1px solid var(--m2m-border-subtle)',
                      borderRadius: 'var(--m2m-radius-xs)',
                      overflow: 'hidden',
                      background: 'var(--m2m-bg-inset)',
                      cursor: 'pointer',
                      boxShadow: 'var(--m2m-shadow-elevated)',
                      display: 'block',
                      width: '100%',
                    }}
                    title={`Jump to Beat ${col.beatIndex + 1} (${frame.label} · ${frame.timeSec.toFixed(2)}s)`}
                  >
                    <img
                      src={frame.dataUrl}
                      alt={`Beat ${col.beatIndex + 1} ${frame.label}`}
                      style={{
                        display: 'block',
                        width: '100%',
                        height: 'auto',
                      }}
                    />
                    {col.frames.length > 1 && (
                      <span
                        className="m2m-mono"
                        style={{
                          position: 'absolute',
                          left: '6px',
                          bottom: '6px',
                          padding: '2px 6px',
                          borderRadius: 'var(--m2m-radius-xs)',
                          background: 'var(--m2m-bg-surface)',
                          color: 'var(--m2m-text-primary)',
                          fontSize: 'var(--m2m-font-xs)',
                          fontWeight: 600,
                          opacity: 0.88,
                        }}
                      >
                        {frame.label} · {frame.timeSec.toFixed(1)}s
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
};
