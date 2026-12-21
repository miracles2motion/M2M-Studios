import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Download,
  FileCode2,
  Film,
  Images,
  LayoutGrid,
  Loader2,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { serializeProjectJson, triggerJsonDownload } from '../export/projectJson';
import {
  downloadIndividualBeatSlides,
  exportBeatSlidesDeliverable,
  exportStoryboardSheetPng,
  type BeatSlideItem,
  type StoryboardDensity,
} from '../export/storyboardExport';
import {
  detectWebCodecsCapabilities,
  exportStudioDeliverable,
  triggerBlobDownload,
  type ShutterBlurSamples,
  type VideoExportFormat,
  type VideoExportOutcome,
  type VideoExportProgress,
} from '../export/videoExportEngine';
import { exportAnimatedGif } from '../export/gifExport';
import { exportDocToLottie, downloadLottieJson, type LottieDiagnostic } from '../export/lottieExport';
import { exportTransparentWebm } from '../export/webmExport';
import { plannedTimingBeatIds } from '../audio/voiceoverState';

type DeliverableFormatChoice = VideoExportFormat | 'gif' | 'lottie' | 'slides_png' | 'storyboard_png';
import { useStudioStore } from '../store/studioStore';
import {
  resolutionTierSchema,
  resolvePixelDimensions,
  type ResolutionTier,
} from '../types/motionDoc';

const APP_MILESTONE = 'M6-WebCodecs-Cinema-Video-Export';

export const ExportFlightModal: React.FC = () => {
  const isOpen = useStudioStore((s) => s.isExportModalOpen);
  const setOpen = useStudioStore((s) => s.setExportModalOpen);
  const activeProject = useStudioStore((s) => s.activeProject);
  const byok = useStudioStore((s) => s.byok);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);
  const uiInteractionLog = useStudioStore((s) => s.uiInteractionLog);
  const renderDiagnostics = useStudioStore((s) => s.renderDiagnostics);
  const recordUIEvent = useStudioStore((s) => s.recordUIEvent);
  const recordRenderDiagnostic = useStudioStore((s) => s.recordRenderDiagnostic);

  const [exportFormat, setExportFormat] = useState<DeliverableFormatChoice>('mp4');
  const [exportTier, setExportTier] = useState<ResolutionTier>('1080p');
  const [shutterSamples, setShutterSamples] = useState<ShutterBlurSamples>(4);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [webmAlpha, setWebmAlpha] = useState(true);
  const [slideFrameProgress, setSlideFrameProgress] = useState<number>(0.72);
  const [slideDeliveryMode, setSlideDeliveryMode] = useState<'zip' | 'individual'>('zip');
  const [storyboardDensity, setStoryboardDensity] = useState<StoryboardDensity>('3-frame');
  const [lastSlides, setLastSlides] = useState<BeatSlideItem[]>([]);
  const [lastLottie, setLastLottie] = useState<{
    filename: string;
    diagnostics: LottieDiagnostic[];
    approximations: string[];
  } | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [progress, setProgress] = useState<VideoExportProgress | null>(null);
  const [lastOutcome, setLastOutcome] = useState<VideoExportOutcome | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [inspectorView, setInspectorView] = useState<'flight' | 'json'>('flight');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (activeProject?.doc.format.resolutionTier) {
      setExportTier(activeProject.doc.format.resolutionTier);
    }
  }, [activeProject?.id, activeProject?.doc.format.resolutionTier]);

  useEffect(() => {
    return () => {
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
      }
    };
  }, [previewObjectUrl]);

  // The pretty-printed project JSON is serialized ONLY when the owner
  // actually opens the JSON inspector: serializing (and schema-parsing) a
  // 16-beat project with full flight logs on every modal open hitched — and
  // on a phone could kill — the tab before the export screen even appeared
  // (owner report: "clicked export and the app crashed"). Download/Copy
  // serialize fresh at click time instead.
  const jsonPreview = useMemo(() => {
    if (!activeProject || !isOpen || inspectorView !== 'json') return '';
    return serializeProjectJson({
      project: activeProject,
      includeDiagnostics,
      uiInteractionLog,
      renderDiagnostics,
      appMilestone: APP_MILESTONE,
    });
  }, [activeProject, isOpen, includeDiagnostics, uiInteractionLog, renderDiagnostics, inspectorView]);

  // Opening Export pauses stage playback: rendering previews/encodes while
  // the 60fps stage animates underneath doubles the main-thread load.
  const setPlaying = useStudioStore((s) => s.setPlaying);
  useEffect(() => { if (isOpen) setPlaying(false); }, [isOpen, setPlaying]);

  if (!isOpen || !activeProject) return null;

  const { doc } = activeProject;
  const dims = resolvePixelDimensions(doc.format.aspectRatio, exportTier);
  const totalSec = doc.beats.reduce((acc, b) => acc + b.durationSec, 0);
  const totalFrames = Math.max(1, Math.round(totalSec * doc.format.fps));
  const caps = detectWebCodecsCapabilities();

  const slug = doc.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  const handleStartVideoExport = async () => {
    if (isRendering) return;
    // Gate G2: swap any asset:// refs for blobs BEFORE the renderer reads the
    // doc — exports are always full canonical data, never refs.
    await useStudioStore.getState().ensureActiveProjectHydrated();
    const exportProject = useStudioStore.getState().activeProject;
    if (!exportProject) return;
    const { doc } = exportProject;
    setIsRendering(true);
    setLastOutcome(null);
    setLastSlides([]);
    setLastLottie(null);
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      setPreviewObjectUrl(null);
    }

    const controller = new AbortController();
    abortRef.current = controller;

    recordUIEvent('start_video_export', {
      format: exportFormat,
      resolutionTier: exportTier,
      shutterSamples,
      includeAudio,
    });

    if (exportFormat === 'slides_png' || exportFormat === 'storyboard_png') {
      try {
        if (exportFormat === 'slides_png') {
          const res = await exportBeatSlidesDeliverable(doc, {
            resolutionTier: exportTier,
            frameProgress: slideFrameProgress,
            signal: controller.signal,
            onProgress: (percent, message) =>
              setProgress({
                phase: 'rendering_frames',
                percent,
                completedFrames: Math.round((percent / 100) * doc.beats.length),
                totalFrames: doc.beats.length,
                message,
              }),
          });
          setLastSlides(res.slides);
          if (res.slideCount === 1 || slideDeliveryMode === 'zip') {
            triggerBlobDownload(res.filename, res.blob);
          } else {
            await downloadIndividualBeatSlides(res.slides);
          }
          if (res.slides[0]) {
            setPreviewObjectUrl(URL.createObjectURL(res.slides[0].blob));
          }
          setLastOutcome({
            ok: true,
            filename: res.filename,
            mimeType: res.mimeType,
            blob: res.blob,
            durationSec: totalSec,
            width: dims.width,
            height: dims.height,
            fps: doc.format.fps,
            totalFrames: res.slideCount,
            elapsedMs: res.elapsedMs,
            encoderLabel: res.slideCount === 1 ? 'Beat Slide PNG' : `${res.slideCount} Beat Slides (PNG)`,
            diagnostic: {
              at: Date.now(),
              kind: 'transition_contact_sheet',
              resolution: `${dims.width}x${dims.height}`,
              fps: doc.format.fps,
              durationMs: res.elapsedMs,
              warnings: [],
            },
          });
        } else {
          const res = await exportStoryboardSheetPng(doc, {
            density: storyboardDensity,
            signal: controller.signal,
            onProgress: (percent, message) =>
              setProgress({
                phase: 'rendering_frames',
                percent,
                completedFrames: Math.round((percent / 100) * doc.beats.length),
                totalFrames: doc.beats.length,
                message,
              }),
          });
          triggerBlobDownload(res.filename, res.blob);
          setPreviewObjectUrl(URL.createObjectURL(res.blob));
          setLastOutcome({
            ok: true,
            filename: res.filename,
            mimeType: 'image/png',
            blob: res.blob,
            durationSec: totalSec,
            width: res.width,
            height: res.height,
            fps: doc.format.fps,
            totalFrames: res.beatCount * res.framesPerBeat,
            elapsedMs: res.elapsedMs,
            encoderLabel: `Storyboard PNG (${res.beatCount} beats · ${res.framesPerBeat}/beat)`,
            diagnostic: {
              at: Date.now(),
              kind: 'transition_contact_sheet',
              resolution: `${res.width}x${res.height}`,
              fps: doc.format.fps,
              durationMs: res.elapsedMs,
              warnings: [],
            },
          });
        }
      } catch (err) {
        const aborted = controller.signal.aborted;
        setLastOutcome({
          ok: false,
          aborted,
          error: err instanceof Error ? err.message : 'Image export failed.',
          filename: '',
          mimeType: 'image/png',
          blob: null,
          durationSec: totalSec,
          width: dims.width,
          height: dims.height,
          fps: doc.format.fps,
          totalFrames: doc.beats.length,
          elapsedMs: 0,
          encoderLabel: 'PNG Export',
          diagnostic: {
            at: Date.now(),
            kind: 'transition_contact_sheet',
            resolution: `${dims.width}x${dims.height}`,
            fps: doc.format.fps,
            durationMs: 0,
            warnings: [err instanceof Error ? err.message : 'Image export failed.'],
          },
        });
      } finally {
        abortRef.current = null;
        setIsRendering(false);
      }
      return;
    }

    if (exportFormat === 'gif') {
      try {
        const gifOutcome = await exportAnimatedGif({
          doc,
          preserveBeatIds: [...plannedTimingBeatIds(activeProject?.implementationPlan, doc)],
          resolutionTier: exportTier,
          signal: controller.signal,
          onProgress: (p) => setProgress(p),
        });
        setLastOutcome(gifOutcome);
        recordRenderDiagnostic(gifOutcome.diagnostic);
        if (gifOutcome.ok && gifOutcome.blob) {
          triggerBlobDownload(gifOutcome.filename, gifOutcome.blob);
          setPreviewObjectUrl(URL.createObjectURL(gifOutcome.blob));
        }
      } catch (err) {
        const aborted = controller.signal.aborted;
        setLastOutcome({
          ok: false,
          aborted,
          error: err instanceof Error ? err.message : 'GIF export failed.',
          filename: '',
          mimeType: 'image/gif',
          blob: null,
          durationSec: totalSec,
          width: dims.width,
          height: dims.height,
          fps: doc.format.fps,
          totalFrames,
          elapsedMs: 0,
          encoderLabel: 'GIF Export',
          diagnostic: {
            at: Date.now(),
            kind: 'transition_contact_sheet',
            resolution: `${dims.width}x${dims.height}`,
            fps: doc.format.fps,
            durationMs: 0,
            warnings: [err instanceof Error ? err.message : 'GIF export failed.'],
          },
        });
      } finally {
        abortRef.current = null;
        setIsRendering(false);
      }
      return;
    }

    if (exportFormat === 'lottie') {
      try {
        const lottieRes = exportDocToLottie(doc, { resolutionTier: exportTier });
        const json = JSON.stringify(lottieRes.lottie, null, 2);
        downloadLottieJson(lottieRes.filename, lottieRes.lottie);
        setLastLottie({
          filename: lottieRes.filename,
          diagnostics: lottieRes.diagnostics,
          approximations: lottieRes.approximations,
        });
        const lottieOutcome = {
          ok: true as const,
          filename: lottieRes.filename,
          mimeType: 'application/json',
          blob: new Blob([json], { type: 'application/json' }),
          durationSec: totalSec,
          width: dims.width,
          height: dims.height,
          fps: doc.format.fps,
          totalFrames,
          elapsedMs: 0,
          encoderLabel: `Lottie 2D subset (${lottieRes.diagnostics.length} preflight notes)`,
          diagnostic: {
            at: Date.now(),
            kind: 'transition_contact_sheet' as const,
            resolution: `${dims.width}x${dims.height}`,
            fps: doc.format.fps,
            durationMs: 0,
            warnings: [
              ...(lottieRes.diagnostics.length === 0
                ? ['All layers translated; no preflight notes.']
                : [`${lottieRes.diagnostics.length} layer(s) need review (see preflight list below).`]),
              ...lottieRes.approximations,
            ],
          },
        };
        setLastOutcome(lottieOutcome);
        recordRenderDiagnostic(lottieOutcome.diagnostic);
        recordUIEvent('export_lottie_json', {
          resolutionTier: exportTier,
          diagnostics: lottieRes.diagnostics.length,
        });
      } catch (err) {
        setLastOutcome({
          ok: false,
          error: err instanceof Error ? err.message : 'Lottie export failed.',
          filename: '',
          mimeType: 'application/json',
          blob: null,
          durationSec: totalSec,
          width: dims.width,
          height: dims.height,
          fps: doc.format.fps,
          totalFrames,
          elapsedMs: 0,
          encoderLabel: 'Lottie Export',
          diagnostic: {
            at: Date.now(),
            kind: 'transition_contact_sheet',
            resolution: `${dims.width}x${dims.height}`,
            fps: doc.format.fps,
            durationMs: 0,
            warnings: [err instanceof Error ? err.message : 'Lottie export failed.'],
          },
        });
      } finally {
        abortRef.current = null;
        setIsRendering(false);
      }
      return;
    }

    const outcome =
      exportFormat === 'webm' && webmAlpha
        ? await exportTransparentWebm({
            doc,
            preserveBeatIds: [...plannedTimingBeatIds(activeProject?.implementationPlan, doc)],
            resolutionTier: exportTier,
            alpha: true,
            shutterSamples,
            includeAudio,
            signal: controller.signal,
            onProgress: (p) => setProgress(p),
          })
        : await exportStudioDeliverable({
      doc,
      format: exportFormat,
      resolutionTier: exportTier,
      shutterSamples,
      includeAudio,
      preserveBeatIds: [...plannedTimingBeatIds(activeProject?.implementationPlan, doc)],
      byok,
      onSyncedDoc: (syncedDoc) => {
        mutateDoc(
          'export_sync_voiceover',
          'Synthesized & synced Studio Neural voiceovers for export',
          () => syncedDoc
        );
      },
      signal: controller.signal,
      onProgress: (p) => setProgress(p),
    });

    abortRef.current = null;
    setIsRendering(false);
    setLastOutcome(outcome);
    recordRenderDiagnostic(outcome.diagnostic);

    if (outcome.ok && outcome.blob) {
      triggerBlobDownload(outcome.filename, outcome.blob);
      if (outcome.mimeType.startsWith('video/') || outcome.mimeType.startsWith('audio/')) {
        setPreviewObjectUrl(URL.createObjectURL(outcome.blob));
      }
    }
  };

  const handleCancelRender = () => {
    abortRef.current?.abort();
  };

  const handleDownloadJson = async () => {
    recordUIEvent('export_project_json', { includeDiagnostics });
    // Gate G2: serialize the LIVE (hydrated) record, not the render snapshot.
    const proj = (await useStudioStore.getState().ensureActiveProjectHydrated()) ?? activeProject;
    const content = serializeProjectJson({
      project: proj,
      includeDiagnostics,
      uiInteractionLog: useStudioStore.getState().uiInteractionLog,
      renderDiagnostics,
      appMilestone: APP_MILESTONE,
    });
    triggerJsonDownload(`${slug || 'm2m-film'}.project.json`, content);
  };

  const handleCopyJson = async () => {
    const proj = (await useStudioStore.getState().ensureActiveProjectHydrated()) ?? activeProject;
    await navigator.clipboard.writeText(serializeProjectJson({
      project: proj,
      includeDiagnostics,
      uiInteractionLog: useStudioStore.getState().uiInteractionLog,
      renderDiagnostics,
      appMilestone: APP_MILESTONE,
    }));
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
        padding: '14px',
      }}
      onClick={() => {
        if (!isRendering) setOpen(false);
      }}
    >
      <div
        className="m2m-card m2m-scroll"
        style={{
          width: '100%',
          maxWidth: '820px',
          maxHeight: '90dvh',
          overflowY: 'auto',
          padding: '20px',
          boxShadow: 'var(--m2m-shadow-floating)',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
              Export Cinema Video, Master Audio &amp; Flight Recorder
            </h2>
            <div style={{ fontSize: '12px', color: 'var(--m2m-text-secondary)' }}>
              {dims.width}×{dims.height} ({doc.format.aspectRatio} · {doc.format.fps}fps · {totalFrames} frames ·{' '}
              {totalSec.toFixed(1)}s)
            </div>
          </div>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            disabled={isRendering}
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
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '12px',
          }}
        >
          {/* Card 1: Real Cinema Video & Master Audio Export (LIVE M6) */}
          <div
            style={{
              padding: '14px',
              borderRadius: 'var(--m2m-radius-md)',
              background: 'var(--m2m-bg-elevated)',
              border: '1px solid var(--m2m-border-accent)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '11px',
            }}
          >
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '6px',
                  gap: '6px',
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
                  <Film size={16} style={{ color: 'var(--m2m-accent-2)' }} /> Render Video / Audio
                </span>
                <span className="m2m-badge m2m-mono" style={{ color: 'var(--m2m-ok)' }}>
                  {caps.hasVideoEncoder ? 'WEBCODECS HW · LIVE' : 'STREAM MUX · LIVE'}
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: '8px', marginTop: '8px' }}>
                <div>
                  <label className="m2m-label">Deliverable Format</label>
                  <select
                    className="m2m-select"
                    disabled={isRendering}
                    value={exportFormat}
                    onChange={(e) => setExportFormat(e.target.value as DeliverableFormatChoice)}
                  >
                    <option value="mp4">.mp4 Video (H.264 + Audio)</option>
                    <option value="webm">.webm Video (Universal)</option>
                    <option value="gif">.gif Animated Loop (256 colors)</option>
                    <option value="lottie">.json Lottie 2D Subset (AE-ready + preflight notes)</option>
                    <option value="slides_png">
                      {doc.beats.length === 1
                        ? '.png Slide Image (1 Beat = 1 PNG)'
                        : `.png Beat Slides (${doc.beats.length} Beats = ${doc.beats.length} PNGs)`}
                    </option>
                    <option value="storyboard_png">.png Storyboard Sheet (All Beats)</option>
                    <option value="wav">.wav Master Audio (48kHz)</option>
                    <option value="png_zip">.zip PNG Frames + WAV</option>
                  </select>
                </div>

                <div>
                  <label className="m2m-label">Resolution</label>
                  <select
                    className="m2m-select"
                    disabled={isRendering || exportFormat === 'wav' || exportFormat === 'storyboard_png'}
                    value={exportTier}
                    onChange={(e) => setExportTier(e.target.value as ResolutionTier)}
                  >
                    {resolutionTierSchema.options.map((rt) => (
                      <option key={rt} value={rt}>
                        {rt === '240p'
                          ? '240p Compact Draft'
                          : rt === '480p'
                          ? '480p SD'
                          : rt === '720p'
                          ? '720p Fast HD'
                          : rt === '1080p'
                          ? '1080p Full HD'
                          : rt === '1440p'
                          ? '1440p 2K QHD'
                          : '2160p 4K Cinema UHD'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {exportFormat === 'slides_png' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '8px' }}>
                  <div>
                    <label className="m2m-label">Capture Frame</label>
                    <select
                      className="m2m-select"
                      disabled={isRendering}
                      value={String(slideFrameProgress)}
                      onChange={(e) => setSlideFrameProgress(Number(e.target.value))}
                    >
                      <option value="0.5">Mid-Beat (50%)</option>
                      <option value="0.72">Settled Hero (72%)</option>
                      <option value="0.92">Final Hold (92%)</option>
                    </select>
                  </div>
                  {doc.beats.length > 1 && (
                    <div>
                      <label className="m2m-label">Download Mode</label>
                      <select
                        className="m2m-select"
                        disabled={isRendering}
                        value={slideDeliveryMode}
                        onChange={(e) => setSlideDeliveryMode(e.target.value as 'zip' | 'individual')}
                      >
                        <option value="zip">Single .zip ({doc.beats.length} PNGs)</option>
                        <option value="individual">Individual PNG Files</option>
                      </select>
                    </div>
                  )}
                </div>
              )}

              {exportFormat === 'storyboard_png' && (
                <div style={{ marginTop: '8px' }}>
                  <label className="m2m-label">Storyboard Layout</label>
                  <select
                    className="m2m-select"
                    disabled={isRendering}
                    value={storyboardDensity}
                    onChange={(e) => setStoryboardDensity(e.target.value as StoryboardDensity)}
                  >
                    <option value="3-frame">3 Frames / Beat (Intro → Mid → Settled Columns)</option>
                    <option value="1-frame">1 Frame / Beat (Compact Slide Strip)</option>
                  </select>
                </div>
              )}

              {exportFormat !== 'wav' && exportFormat !== 'gif' && exportFormat !== 'lottie' && exportFormat !== 'slides_png' && exportFormat !== 'storyboard_png' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '8px', marginTop: '8px', alignItems: 'end' }}>
                  <div>
                    <label className="m2m-label">180° Shutter Motion Blur</label>
                    <select
                      className="m2m-select"
                      disabled={isRendering}
                      value={shutterSamples}
                      onChange={(e) => setShutterSamples(Number(e.target.value) as ShutterBlurSamples)}
                    >
                      <option value={1}>1× Crisp (Fastest)</option>
                      <option value={4}>4× Cinema 180° Shutter</option>
                      <option value={8}>8× Pro 180° Shutter</option>
                      <option value={12}>12× Master 180° Shutter</option>
                    </select>
                  </div>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '12px',
                      cursor: 'pointer',
                      paddingBottom: '6px',
                    }}
                  >
                    <input
                      type="checkbox"
                      disabled={isRendering}
                      checked={includeAudio}
                      onChange={(e) => setIncludeAudio(e.target.checked)}
                    />
                    <Volume2 size={13} />
                    <span>48kHz Audio</span>
                  </label>
                </div>
              )}
              {exportFormat === 'webm' && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '12px',
                    cursor: 'pointer',
                    marginTop: '8px',
                  }}
                >
                  <input
                    type="checkbox"
                    disabled={isRendering}
                    checked={webmAlpha}
                    onChange={(e) => setWebmAlpha(e.target.checked)}
                  />
                  <span>Transparent alpha (VP9 overlay for NLEs)</span>
                </label>
              )}
              {exportFormat === 'gif' && (
                <div style={{ fontSize: '11px', color: 'var(--m2m-text-secondary)', marginTop: '8px' }}>
                  Silent looping GIF · capped at 15fps and 480px for small files.
                </div>
              )}
              {exportFormat === 'lottie' && (
                <div style={{ fontSize: '11px', color: 'var(--m2m-text-secondary)', marginTop: '8px' }}>
                  2D shape/text/transform subset as AE-ready JSON · 3D, mattes &amp; FX surface as preflight notes below.
                </div>
              )}
            </div>

            {/* Live Progress Bar */}
            {isRendering && progress && (
              <div
                style={{
                  padding: '9px 10px',
                  borderRadius: 'var(--m2m-radius-sm)',
                  background: 'var(--m2m-bg-inset)',
                  border: '1px solid var(--m2m-border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                  <span style={{ color: 'var(--m2m-text-secondary)' }}>{progress.message}</span>
                  <strong className="m2m-mono">{progress.percent}%</strong>
                </div>
                <div
                  style={{
                    height: '6px',
                    borderRadius: '999px',
                    background: 'var(--m2m-bg-surface)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${progress.percent}%`,
                      height: '100%',
                      background: 'var(--m2m-brand)',
                      transition: 'width 120ms linear',
                    }}
                  />
                </div>
              </div>
            )}

            {/* Completed Render Summary + Re-Download */}
            {!isRendering && lastOutcome && (
              <div
                style={{
                  padding: '9px 10px',
                  borderRadius: 'var(--m2m-radius-sm)',
                  background: 'var(--m2m-bg-inset)',
                  border: `1px solid ${
                    lastOutcome.ok ? 'var(--m2m-border-accent)' : 'var(--m2m-danger)'
                  }`,
                  fontSize: 'var(--m2m-font-md)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                {lastOutcome.ok && lastOutcome.blob ? (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                      <strong style={{ color: 'var(--m2m-ok)' }}>
                        Ready: {lastOutcome.filename}
                      </strong>
                      <span className="m2m-mono" style={{ color: 'var(--m2m-text-muted)' }}>
                        {(lastOutcome.blob.size / (1024 * 1024)).toFixed(2)} MB ·{' '}
                        {(lastOutcome.elapsedMs / 1000).toFixed(1)}s
                      </span>
                    </div>
                    <div style={{ fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-text-secondary)' }}>
                      Encoder: {lastOutcome.encoderLabel}
                      {lastOutcome.frameProfile && ` · p95 ${lastOutcome.frameProfile.p95Ms}ms/frame`}
                    </div>
                    {lastOutcome.diagnostic?.warnings && lastOutcome.diagnostic.warnings.length > 0 && (
                      <div style={{ fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-warn)', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        {lastOutcome.diagnostic.warnings.map((w, idx) => (
                          <span key={idx}>⚠ {w}</span>
                        ))}
                      </div>
                    )}
                    {exportFormat === 'lottie' && lastLottie && lastLottie.diagnostics.length > 0 && (
                      <div style={{ fontSize: 'var(--m2m-font-sm)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <strong style={{ color: 'var(--m2m-text-primary)' }}>
                          Preflight diagnostics ({lastLottie.diagnostics.length})
                        </strong>
                        <div className="m2m-scroll" style={{ maxHeight: '120px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                          {lastLottie.diagnostics.map((d) => (
                            <div key={`${d.beatId ?? 'film'}-${d.layerId}`} style={{ color: 'var(--m2m-text-secondary)' }}>
                              <span className="m2m-mono" style={{ color: 'var(--m2m-warn)' }}>{d.layerName}</span>
                              {d.beatId ? <span className="m2m-mono"> · {d.beatId}</span> : null}
                              <span> — {d.reason}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {previewObjectUrl && lastOutcome.mimeType.startsWith('video/') && (
                      <video
                        src={previewObjectUrl}
                        controls
                        playsInline
                        style={{
                          width: '100%',
                          maxHeight: '170px',
                          borderRadius: 'var(--m2m-radius-sm)',
                          background: 'var(--m2m-cinema-mat)',
                        }}
                      />
                    )}
                    {previewObjectUrl && lastOutcome.mimeType.startsWith('audio/') && (
                      <audio src={previewObjectUrl} controls style={{ width: '100%' }} />
                    )}
                    {previewObjectUrl && (lastOutcome.mimeType.startsWith('image/') || lastSlides.length > 0) && (
                      <img
                        src={previewObjectUrl}
                        alt="Export preview"
                        style={{
                          width: '100%',
                          maxHeight: '170px',
                          objectFit: 'contain',
                          borderRadius: 'var(--m2m-radius-sm)',
                          background: 'var(--m2m-cinema-mat)',
                        }}
                      />
                    )}
                    {lastSlides.length > 1 && (
                      <button
                        type="button"
                        className="m2m-btn m2m-btn-ghost"
                        style={{ padding: '4px 8px', fontSize: '11px', alignSelf: 'flex-start' }}
                        onClick={() => void downloadIndividualBeatSlides(lastSlides)}
                      >
                        <Images size={12} /> Download all {lastSlides.length} individual PNGs
                      </button>
                    )}
                  </>
                ) : (
                  <span style={{ color: 'var(--m2m-danger)' }}>
                    {lastOutcome.aborted
                      ? 'Render cancelled.'
                      : `Export error: ${lastOutcome.error ?? 'Unknown failure'}`}
                  </span>
                )}
              </div>
            )}

            <div style={{ display: 'flex', gap: '8px' }}>
              {isRendering ? (
                <button
                  type="button"
                  className="m2m-btn"
                  style={{ flex: 1, color: 'var(--m2m-danger)' }}
                  onClick={handleCancelRender}
                >
                  <Square size={13} /> Cancel Render
                </button>
              ) : (
                <button
                  type="button"
                  className="m2m-btn m2m-btn-brand"
                  style={{ flex: 1 }}
                  onClick={handleStartVideoExport}
                >
                  {isRendering ? (
                    <Loader2 size={14} />
                  ) : exportFormat === 'slides_png' ? (
                    <Images size={14} />
                  ) : exportFormat === 'storyboard_png' ? (
                    <LayoutGrid size={14} />
                  ) : (
                    <Download size={14} />
                  )}
                  <span>
                    Render &amp; Download{' '}
                    {exportFormat === 'mp4'
                      ? '.mp4'
                      : exportFormat === 'webm'
                      ? '.webm'
                      : exportFormat === 'gif'
                      ? 'Loop .gif'
                      : exportFormat === 'lottie'
                      ? 'Lottie .json'
                      : exportFormat === 'slides_png'
                      ? doc.beats.length === 1
                        ? 'Slide .png'
                        : `${doc.beats.length} Slides`
                      : exportFormat === 'storyboard_png'
                      ? 'Storyboard .png'
                      : exportFormat === 'wav'
                      ? '.wav'
                      : '.zip'}
                  </span>
                </button>
              )}

              {!isRendering && lastOutcome?.ok && lastOutcome.blob && (
                <button
                  type="button"
                  className="m2m-btn"
                  onClick={() => triggerBlobDownload(lastOutcome.filename, lastOutcome.blob!)}
                  title="Save exported file again"
                >
                  <Download size={14} />
                </button>
              )}
            </div>
          </div>

          {/* Card 2: project.json Flight Recorder */}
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
                  <FileCode2 size={16} style={{ color: 'var(--m2m-accent)' }} /> project.json (Flight Recorder)
                </span>
                <span className="m2m-badge" style={{ color: 'var(--m2m-ok)' }}>
                  LIVE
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
                <code className="m2m-mono">rail</code> OpenUI cards, UI trail ({uiInteractionLog.length} events),
                render diagnostics ({renderDiagnostics.length}), and <code className="m2m-mono">aiFlightLog</code> (
                {activeProject.aiFlightLog.length} turns) with <code className="m2m-mono">redactSecrets()</code>.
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
                <FileCode2 size={12} /> Raw project.json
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
                maxHeight: '220px',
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
                      fontSize: 'var(--m2m-font-md)',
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
                          fontSize: 'var(--m2m-font-sm)',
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
                maxHeight: '220px',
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
