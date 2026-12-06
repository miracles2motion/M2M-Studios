import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, Copy, Layers, Music, Plus, Sparkles, Trash2, Volume2, VolumeX } from 'lucide-react';
import { renderMasterMixBuffer } from '../audio/musicAndMixEngine';
import { resolveLayerTimeWindow } from '../stage/layerTiming';
import { computeBeatReadTimeFloorSec, lintMotionDoc } from '../ops/lintMotionDoc';
import { countFixableIssues, fixPromptFor, lintLinesFromQa } from '../ops/autoRepair';
import { useStudioStore } from '../store/studioStore';
import type { BeatNode } from '../types/motionDoc';

interface TimelineDockProps {
  compact?: boolean;
  layout?: 'horizontal' | 'vertical';
}

function summarizeBeatPreview(beat: BeatNode): string {
  for (const l of beat.layers) {
    if (l.kind === 'text' && l.text?.trim()) {
      return l.text.replace(/[*~/]/g, '');
    }
    if (l.kind === 'metric' && l.metricValue) {
      return `${l.metricValue} ${l.metricLabel ?? ''}`.trim();
    }
    if (l.kind === 'widget' && l.widgetKind) {
      return `Widget · ${l.widgetKind}`;
    }
  }
  if (beat.headline?.trim()) return beat.headline.replace(/[*~/]/g, '');
  return 'Blank canvas — tap + Add';
}

export const TimelineDock: React.FC<TimelineDockProps> = ({ compact = false, layout = 'horizontal' }) => {
  const isVertical = layout === 'vertical';
  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const selectedLayerId = useStudioStore((s) => s.selectedLayerId);
  const currentTimeSec = useStudioStore((s) => s.currentTimeSec);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const selectBeat = useStudioStore((s) => s.selectBeat);
  const selectLayer = useStudioStore((s) => s.selectLayer);
  const intentLedger = useStudioStore((s) => s.activeProject?.intentLedger);
  const setBeatProgress = useStudioStore((s) => s.setBeatProgress);
  const seekTo = useStudioStore((s) => s.seekTo);
  const addBeatAfterSelected = useStudioStore((s) => s.addBeatAfterSelected);
  const duplicateSelectedBeat = useStudioStore((s) => s.duplicateSelectedBeat);
  const deleteSelectedBeat = useStudioStore((s) => s.deleteSelectedBeat);
  const moveSelectedBeat = useStudioStore((s) => s.moveSelectedBeat);
  const autoFixReadTimeFloors = useStudioStore((s) => s.autoFixReadTimeFloors);
  const fixQaIssues = useStudioStore((s) => s.fixQaIssues);
  const activeDoc = useStudioStore((s) => s.activeProject?.doc);
  const liveWaveformPeaks = useStudioStore((s) => s.liveWaveformPeaks);
  const fixableCount = useMemo(() => (activeDoc ? countFixableIssues(activeDoc) : 0), [activeDoc]);
  const qaLines = useMemo(() => (activeDoc ? lintLinesFromQa(lintMotionDoc(activeDoc)) : []), [activeDoc]);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);
  const qaReport = useStudioStore((s) => s.qaReport);

  const [showLayerTracks, setShowLayerTracks] = useState(false);
  const [trimPreview, setTrimPreview] = useState<{ beatId: string; durationSec: number } | null>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Fast 6kHz deterministic fallback waveform & window.EVENTS preview; live decoded mix peaks override when ready.
  const audioPreview = useMemo(() => {
    if (!activeProject) return null;
    const mix = renderMasterMixBuffer(activeProject.doc, {
      sampleRate: 6000,
      includeMetronome: false,
    });
    const peaks =
      activeProject.doc.audio.customMusicPeaks &&
      activeProject.doc.audio.customMusicPeaks.length > 8
        ? activeProject.doc.audio.customMusicPeaks
        : liveWaveformPeaks.length > 8
        ? liveWaveformPeaks
        : mix.waveformPeaks;
    return {
      peaks,
      events: mix.events,
      worstSyncOffsetMs: mix.worstSyncOffsetMs,
    };
  }, [activeProject?.doc, liveWaveformPeaks]);

  useEffect(() => {
    if (!selectedBeatId) return;
    const el = cardRefs.current[selectedBeatId];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({
        behavior: isPlaying ? 'smooth' : 'auto',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [selectedBeatId, isPlaying]);

  if (!activeProject) return null;
  const { beats } = activeProject.doc;
  const effectiveDuration = (b: BeatNode) =>
    trimPreview && trimPreview.beatId === b.id ? trimPreview.durationSec : b.durationSec;
  const totalSec = beats.reduce((acc, b) => acc + effectiveDuration(b), 0);
  const playheadPct = totalSec > 0 ? Math.min(100, (currentTimeSec / totalSec) * 100) : 0;
  const rawSelectedIdx = beats.findIndex((b) => b.id === selectedBeatId);
  const activeSelectedIdx = rawSelectedIdx >= 0 ? rawSelectedIdx : 0;
  const selectedBeat = beats[activeSelectedIdx] ?? beats[0];

  const pxPerSec = compact ? 46 : 58;
  const rulerTicks = useMemo(() => {
    const out: number[] = [];
    const step = totalSec > 24 ? 4 : totalSec > 12 ? 2 : 1;
    for (let t = 0; t <= Math.ceil(totalSec); t += step) {
      out.push(t);
    }
    return out;
  }, [totalSec]);

  const hasExplicitLayerAudio =
    activeProject.doc.audio.sfxEnabled !== false &&
    activeProject.doc.audio.elementSfxEnabled !== false &&
    beats.some((b) =>
      b.layers.some((l) => l.soundCue && l.soundCue !== 'auto' && l.soundCue !== 'none')
    );

  const beginBeatTrim = (e: React.PointerEvent, beat: BeatNode) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startDur = beat.durationSec;
    let latestDur = startDur;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      latestDur = Math.max(1.0, Math.min(30.0, Math.round((startDur + dx / pxPerSec) * 10) / 10));
      setTrimPreview({ beatId: beat.id, durationSec: latestDur });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setTrimPreview(null);
      if (Math.abs(latestDur - startDur) >= 0.05) {
        mutateDoc('trim_beat_duration', `Trimmed beat duration to ${latestDur.toFixed(1)}s`, (d) => ({
          ...d,
          beats: d.beats.map((b) => (b.id === beat.id ? { ...b, durationSec: latestDur } : b)),
        }));
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        padding: compact ? '8px 12px' : '9px 14px',
        gap: '6px',
        background: 'var(--m2m-bg-surface)',
      }}
    >
      {/* Top Timeline Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          flexWrap: 'wrap',
          flexShrink: 0,
          minHeight: '28px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0 }}>
          <span className="m2m-label" style={{ marginBottom: 0, whiteSpace: 'nowrap' }}>
            TIMELINE ({beats.length} {beats.length === 1 ? 'BEAT' : 'BEATS'})
          </span>
          <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)', whiteSpace: 'nowrap' }}>
            {totalSec.toFixed(1)}s · {activeProject.doc.audio.bpm} BPM
          </span>
          {!compact && selectedBeat && (
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost m2m-mono"
              style={{
                height: '24px',
                padding: '0 7px',
                fontSize: '10.5px',
                color: showLayerTracks ? 'var(--m2m-text-brand)' : 'var(--m2m-text-secondary)',
                borderColor: showLayerTracks ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)',
              }}
              onClick={() => setShowLayerTracks((v) => !v)}
              title="Toggle per-layer timing tracks & keyframe markers for the selected beat"
            >
              {showLayerTracks ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              <Layers size={11} />
              <span>Tracks ({selectedBeat.layers.length})</span>
            </button>
          )}
          {!compact && audioPreview && (
            (activeProject.doc.audio.sfxEnabled === false ||
              (activeProject.doc.audio.soundPack === 'silent' && !hasExplicitLayerAudio)) &&
            (activeProject.doc.audio.musicEnabled === false ||
              (activeProject.doc.audio.musicBed === 'none' &&
                !activeProject.doc.audio.customMusicDataUrl &&
                !activeProject.doc.audio.openverseMusicUrl)) &&
            !activeProject.doc.audio.voiceoverEnabled ? (
              <span
                className="m2m-badge m2m-mono"
                style={{ fontSize: '10px', padding: '1px 6px', color: 'var(--m2m-text-muted)', whiteSpace: 'nowrap' }}
                title="Sound is OFF (0 KB downloaded) — enable global audio in the Audio tab or per-element SFX in Props"
              >
                <VolumeX size={10} /> Sound OFF
              </span>
            ) : (
              <span
                className="m2m-badge m2m-mono"
                style={{ fontSize: '10px', padding: '1px 6px', color: 'var(--m2m-ok)', whiteSpace: 'nowrap' }}
                title={`window.EVENTS (${audioPreview.events.length} peak-aligned real SND/CC0 cues) · Worst transient offset ${audioPreview.worstSyncOffsetMs}ms (< 1 frame)`}
              >
                <Volume2 size={10} /> {audioPreview.events.length} cues · {audioPreview.worstSyncOffsetMs.toFixed(1)}ms
              </span>
            )
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost m2m-mono"
            style={{
              height: '27px',
              padding: '0 8px',
              fontSize: '10.5px',
              color: activeProject.doc.audio.metronomeEnabled
                ? 'var(--m2m-text-brand)'
                : 'var(--m2m-text-muted)',
              borderColor: activeProject.doc.audio.metronomeEnabled
                ? 'var(--m2m-border-accent)'
                : 'var(--m2m-border-subtle)',
            }}
            onClick={() =>
              mutateDoc(
                'toggle_metronome',
                activeProject.doc.audio.metronomeEnabled
                  ? 'Disabled studio beat-grid metronome'
                  : 'Enabled studio beat-grid metronome',
                (d) => ({
                  ...d,
                  audio: { ...d.audio, metronomeEnabled: !d.audio.metronomeEnabled },
                })
              )
            }
            title="Track 4 Studio Beat-Grid Metronome (preview only — never exported to MP4)"
          >
            <Music size={11} /> Click
          </button>
          {qaReport && qaReport.score < 100 && (
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ height: '27px', padding: '0 8px', fontSize: '11px', color: 'var(--m2m-warn)', borderColor: 'var(--m2m-warn)' }}
              onClick={autoFixReadTimeFloors}
              title="Auto-heal beat read-time floors & spatial bounds"
            >
              <Sparkles size={12} /> Auto-Heal
            </button>
          )}
          {fixableCount > 0 && (
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ height: '27px', padding: '0 8px', fontSize: '11px', color: 'var(--m2m-warn)', borderColor: 'var(--m2m-warn)' }}
              onClick={fixQaIssues}
              title="Fix the QA issues the repair pipeline can change: asset names, camera runs, reading time, overlaps, safe zone. Undo restores the film."
            >
              <Sparkles size={12} /> Fix {fixableCount} issue{fixableCount === 1 ? '' : 's'}
            </button>
          )}
          {qaLines.length > 0 && (
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ height: '27px', padding: '0 8px', fontSize: '11px' }}
              onClick={() => { void navigator.clipboard?.writeText(fixPromptFor(qaLines)); }}
              title="Copy the QA notes as a prompt. Paste it into any AI with the file to get a corrected JSON back."
            >
              <Copy size={12} /> Copy fix prompt
            </button>
          )}
          <button
            type="button"
            className="m2m-btn"
            style={{ height: '27px', padding: '0 7px' }}
            onClick={() => moveSelectedBeat(-1)}
            title="Move Beat Earlier"
          >
            <ArrowLeft size={13} />
          </button>
          <button
            type="button"
            className="m2m-btn"
            style={{ height: '27px', padding: '0 7px' }}
            onClick={() => moveSelectedBeat(1)}
            title="Move Beat Later"
          >
            <ArrowRight size={13} />
          </button>
          <button
            type="button"
            className="m2m-btn"
            style={{ height: '27px', padding: '0 8px' }}
            onClick={duplicateSelectedBeat}
            title="Duplicate Selected Beat"
          >
            <Copy size={13} />
          </button>
          <button
            type="button"
            className="m2m-btn"
            style={{ height: '27px', padding: '0 8px' }}
            onClick={deleteSelectedBeat}
            disabled={beats.length <= 1}
            title="Delete Selected Beat"
          >
            <Trash2 size={13} />
          </button>
          <button
            type="button"
            className="m2m-btn m2m-btn-primary"
            style={{ height: '27px', padding: '0 10px', fontSize: '12px' }}
            onClick={addBeatAfterSelected}
          >
            <Plus size={13} /> Beat
          </button>
        </div>
      </div>

      {/* Interactive Scrub + Time Ruler + Multi-Track Audio Waveform & EVENTS Transient Lane */}
      <div
        style={{
          position: 'relative',
          height: compact ? '20px' : '28px',
          borderRadius: 'var(--m2m-radius-sm)',
          background: 'var(--m2m-bg-inset)',
          border: '1px solid var(--m2m-border-subtle)',
          cursor: 'pointer',
          flexShrink: 0,
          overflow: 'hidden',
        }}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          seekTo(ratio * totalSec);
        }}
        title="Time Ruler, Audio Waveform & window.EVENTS Foley Lane — click anywhere to scrub playhead"
      >
        {/* Time Ruler Markers */}
        {!compact && totalSec > 0 && (
          <div aria-hidden="true" style={{ position: 'absolute', inset: '0 4px', pointerEvents: 'none' }}>
            {rulerTicks.map((t) => (
              <span
                key={t}
                className="m2m-mono"
                style={{
                  position: 'absolute',
                  left: `${Math.min(97, (t / totalSec) * 100)}%`,
                  top: '1px',
                  fontSize: '8.5px',
                  color: 'var(--m2m-text-muted)',
                  opacity: 0.72,
                }}
              >
                {t}s
              </span>
            ))}
          </div>
        )}

        {/* Synthesized / Live-Decoded Waveform Peak Bars */}
        {audioPreview && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: compact ? '2px 4px' : '9px 4px 2px',
              display: 'flex',
              alignItems: 'center',
              gap: '2px',
              pointerEvents: 'none',
            }}
          >
            {audioPreview.peaks.map((pk, idx) => {
              const barPct = (idx / Math.max(1, audioPreview.peaks.length - 1)) * 100;
              const isPast = barPct <= playheadPct;
              return (
                <div
                  key={idx}
                  style={{
                    flex: 1,
                    height: `${Math.max(16, Math.round(pk * 92))}%`,
                    borderRadius: '1px',
                    background: isPast ? 'var(--m2m-accent-2)' : 'var(--m2m-border-strong)',
                    opacity: isPast ? 0.88 : 0.48,
                  }}
                />
              );
            })}
          </div>
        )}

        {/* Peak-aligned Foley Event Transient Ticks (`card.open`, `transition.whoosh`, `cta.resolve`) */}
        {audioPreview &&
          totalSec > 0 &&
          audioPreview.events
            .filter(
              (ev) =>
                ev.name === 'card.open' ||
                ev.name === 'transition.whoosh' ||
                ev.name === 'cta.resolve'
            )
            .map((ev) => (
              <div
                key={ev.id}
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: `${Math.min(99.5, (ev.t / totalSec) * 100)}%`,
                  bottom: 0,
                  width: '2px',
                  height: '5px',
                  background: 'var(--m2m-ok)',
                  pointerEvents: 'none',
                }}
              />
            ))}

        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: `${playheadPct}%`,
            background: 'var(--m2m-accent-soft)',
            opacity: 0.45,
            pointerEvents: 'none',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: `calc(${playheadPct}% - 1px)`,
            top: 0,
            bottom: 0,
            width: '2px',
            background: 'var(--m2m-timeline-playhead)',
            pointerEvents: 'none',
          }}
        />
      </div>

      {/* Auto-Scrolling Beat Filmstrip (Horizontal on Mobile/Compact, Vertical Storyboard on Desktop) */}
      <div
        className="m2m-scroll"
        style={{
          flex: 1,
          minHeight: compact ? '90px' : '102px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          overflowX: isVertical ? 'hidden' : 'auto',
          overflowY: isVertical || showLayerTracks ? 'auto' : 'hidden',
          paddingBottom: '4px',
          paddingRight: isVertical ? '2px' : undefined,
          scrollBehavior: 'smooth',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: isVertical ? 'column' : 'row',
            alignItems: 'stretch',
            gap: '8px',
            flexShrink: 0,
            width: isVertical ? '100%' : undefined,
          }}
        >
          {beats.map((beat, idx) => {
            const isSelected = idx === activeSelectedIdx;
            const floor = computeBeatReadTimeFloorSec(beat);
            const durSec = effectiveDuration(beat);
            const underFloor = durSec + 0.05 < floor;
            const summary = summarizeBeatPreview(beat);
            const cardWidthPx = Math.max(compact ? 116 : 132, Math.round(durSec * pxPerSec));

            return (
              <div
                key={`${beat.id}_${idx}`}
                ref={(el) => {
                  cardRefs.current[beat.id] = el;
                }}
                style={{
                  position: 'relative',
                  flex: isVertical ? '0 0 auto' : `0 0 ${cardWidthPx}px`,
                  width: isVertical ? '100%' : undefined,
                  minHeight: isVertical ? '78px' : compact ? '86px' : '96px',
                  display: 'flex',
                }}
              >
                <button
                  type="button"
                  onClick={() => selectBeat(beat.id)}
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    textAlign: 'left',
                    padding: compact ? '8px 10px' : '9px 12px 9px 11px',
                    borderRadius: 'var(--m2m-radius-md)',
                    background: isSelected ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-elevated)',
                    border: `1.5px solid ${
                      isSelected ? 'var(--m2m-border-accent)' : underFloor ? 'var(--m2m-warn)' : 'var(--m2m-border-subtle)'
                    }`,
                    color: 'var(--m2m-text-primary)',
                    cursor: 'pointer',
                    transition: 'border-color 140ms ease, background 140ms ease',
                    minWidth: 0,
                    minHeight: compact ? '86px' : '98px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      width: '100%',
                      gap: '6px',
                      flexShrink: 0,
                    }}
                  >
                    <span
                      className="m2m-mono"
                      style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--m2m-text-brand)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                    >
                      0{idx + 1} · {(beat.displayName || beat.role).toUpperCase()}
                    </span>
                    <span
                      className="m2m-mono"
                      style={{
                        fontSize: '10.5px',
                        color: underFloor ? 'var(--m2m-warn)' : 'var(--m2m-text-secondary)',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                      }}
                    >
                      {durSec.toFixed(1)}s
                    </span>
                    {(() => {
                      const status = intentLedger?.beats.find((entry) => entry.beatId === beat.id)?.status ?? 'planned';
                      const next = status === 'planned' ? 'in-progress' : status === 'in-progress' ? 'done' : status === 'done' ? 'owner-approved' : 'planned';
                      const color = status === 'owner-approved' ? 'var(--m2m-accent)' : status === 'done' ? 'var(--m2m-success-text)' : status === 'in-progress' ? 'var(--m2m-warn)' : 'var(--m2m-text-muted)';
                      return (
                        <span
                          role="button"
                          tabIndex={0}
                          title={`Progress: ${status}. Click to mark ${next}.`}
                          onClick={(event) => {
                            event.stopPropagation();
                            setBeatProgress(beat.id, next as typeof status);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.stopPropagation();
                              setBeatProgress(beat.id, next as typeof status);
                            }
                          }}
                          style={{
                            fontSize: '9px',
                            fontWeight: 700,
                            letterSpacing: '0.04em',
                            color,
                            border: `1px solid ${color}`,
                            borderRadius: '999px',
                            padding: '1px 6px',
                            whiteSpace: 'nowrap',
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        >
                          {status === 'owner-approved' ? '🔒 APPROVED' : status.toUpperCase()}
                        </span>
                      );
                    })()}
                  </div>

                  <div
                    style={{
                      fontSize: '12px',
                      lineHeight: 1.35,
                      minHeight: '32px',
                      maxHeight: '33px',
                      color: beat.layers.length === 0 ? 'var(--m2m-text-muted)' : 'var(--m2m-text-primary)',
                      overflow: 'hidden',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      margin: '3px 0',
                    }}
                  >
                    {summary}
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      width: '100%',
                      fontSize: '10px',
                      color: 'var(--m2m-text-muted)',
                      fontFamily: 'var(--m2m-font-mono)',
                      flexShrink: 0,
                    }}
                  >
                    <span style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                      {beat.layers.length} {beat.layers.length === 1 ? 'layer' : 'layers'}
                    </span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                      → {beat.transitionOut}
                    </span>
                  </div>
                </button>

                {/* Right-edge Duration Trim Handle */}
                {!compact && (
                  <div
                    role="slider"
                    aria-label={`Trim Beat ${idx + 1} duration`}
                    aria-valuemin={1}
                    aria-valuemax={30}
                    aria-valuenow={durSec}
                    title="Drag right edge to trim beat duration"
                    onPointerDown={(e) => beginBeatTrim(e, beat)}
                    style={{
                      position: 'absolute',
                      right: 0,
                      top: '10px',
                      bottom: '10px',
                      width: '7px',
                      cursor: 'ew-resize',
                      borderRadius: '0 4px 4px 0',
                      background: isSelected ? 'var(--m2m-border-accent)' : 'transparent',
                      opacity: 0.65,
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* Collapsible Selected-Beat Layer Timing & Keyframe Diamond Tracks */}
        {showLayerTracks && !compact && selectedBeat && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              padding: '6px 8px',
              borderRadius: 'var(--m2m-radius-sm)',
              background: 'var(--m2m-bg-inset)',
              border: '1px solid var(--m2m-border-subtle)',
            }}
          >
            {selectedBeat.layers.map((layer) => {
              const win = resolveLayerTimeWindow(layer, selectedBeat.durationSec);
              const leftPct = (win.startSec / Math.max(0.1, selectedBeat.durationSec)) * 100;
              const widthPct = Math.max(4, ((win.endSec - win.startSec) / Math.max(0.1, selectedBeat.durationSec)) * 100);
              const isLayerSel = layer.id === selectedLayerId;
              return (
                <div
                  key={layer.id}
                  onClick={() => selectLayer(layer.id)}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '120px 1fr',
                    alignItems: 'center',
                    gap: '8px',
                    cursor: 'pointer',
                    padding: '2px 4px',
                    borderRadius: '4px',
                    background: isLayerSel ? 'var(--m2m-accent-soft)' : 'transparent',
                  }}
                >
                  <span
                    className="m2m-mono"
                    style={{
                      fontSize: '10px',
                      color: isLayerSel ? 'var(--m2m-text-brand)' : 'var(--m2m-text-secondary)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {layer.name || layer.kind}
                  </span>
                  <div
                    style={{
                      position: 'relative',
                      height: '12px',
                      borderRadius: '4px',
                      background: 'var(--m2m-bg-surface)',
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        left: `${leftPct}%`,
                        width: `${Math.min(100 - leftPct, widthPct)}%`,
                        top: '2px',
                        bottom: '2px',
                        borderRadius: '3px',
                        background: isLayerSel ? 'var(--m2m-brand)' : 'var(--m2m-border-strong)',
                        opacity: 0.78,
                      }}
                    />
                    {(layer.motionKeyframes ?? []).map((kf) => (
                      <div
                        key={kf.id}
                        title={`${kf.channel} @ ${kf.timeSec.toFixed(2)}s`}
                        style={{
                          position: 'absolute',
                          left: `${Math.min(99, (kf.timeSec / Math.max(0.1, selectedBeat.durationSec)) * 100)}%`,
                          top: '2px',
                          width: '7px',
                          height: '7px',
                          background: 'var(--m2m-accent)',
                          transform: 'translateX(-50%) rotate(45deg)',
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
