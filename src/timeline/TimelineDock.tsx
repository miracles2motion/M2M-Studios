import React, { useEffect, useMemo, useRef } from 'react';
import { ArrowLeft, ArrowRight, Copy, Music, Plus, Sparkles, Trash2, Volume2, VolumeX } from 'lucide-react';
import { renderMasterMixBuffer } from '../audio/musicAndMixEngine';
import { computeBeatReadTimeFloorSec, lintMotionDoc } from '../ops/lintMotionDoc';
import { countFixableIssues, fixPromptFor, lintLinesFromQa } from '../ops/autoRepair';
import { useStudioStore } from '../store/studioStore';
import type { BeatNode } from '../types/motionDoc';

interface TimelineDockProps {
  compact?: boolean;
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

export const TimelineDock: React.FC<TimelineDockProps> = ({ compact = false }) => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const currentTimeSec = useStudioStore((s) => s.currentTimeSec);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const selectBeat = useStudioStore((s) => s.selectBeat);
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
  // Count of what "Fix N issues" will change. Recomputed only when the document changes.
  const fixableCount = useMemo(() => (activeDoc ? countFixableIssues(activeDoc) : 0), [activeDoc]);
  const qaLines = useMemo(() => (activeDoc ? lintLinesFromQa(lintMotionDoc(activeDoc)) : []), [activeDoc]);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);
  const qaReport = useStudioStore((s) => s.qaReport);

  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Fast 6kHz deterministic waveform & window.EVENTS preview (0.0ms drift on beat drag/resize!)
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
        : mix.waveformPeaks;
    return {
      peaks,
      events: mix.events,
      worstSyncOffsetMs: mix.worstSyncOffsetMs,
    };
  }, [activeProject?.doc]);

  // Smoothly auto-scroll the active beat card into center view whenever selectedBeatId advances!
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
  const totalSec = beats.reduce((acc, b) => acc + b.durationSec, 0);
  const playheadPct = totalSec > 0 ? Math.min(100, (currentTimeSec / totalSec) * 100) : 0;
  const rawSelectedIdx = beats.findIndex((b) => b.id === selectedBeatId);
  const activeSelectedIdx = rawSelectedIdx >= 0 ? rawSelectedIdx : 0;

  const hasExplicitLayerAudio =
    activeProject.doc.audio.sfxEnabled !== false &&
    activeProject.doc.audio.elementSfxEnabled !== false &&
    beats.some((b) =>
      b.layers.some((l) => l.soundCue && l.soundCue !== 'auto' && l.soundCue !== 'none')
    );

  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        padding: compact ? '8px 12px' : '9px 14px',
        gap: '7px',
        background: 'var(--m2m-bg-surface)',
      }}
    >
      {/* Top Timeline Header — single-line flex bar so header never wraps & crushes beat cards */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'nowrap',
          flexShrink: 0,
          minHeight: '28px',
          overflowX: 'auto',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'nowrap', flexShrink: 0 }}>
          <span className="m2m-label" style={{ marginBottom: 0, whiteSpace: 'nowrap' }}>
            TIMELINE ({beats.length} {beats.length === 1 ? 'BEAT' : 'BEATS'})
          </span>
          <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)', whiteSpace: 'nowrap' }}>
            {totalSec.toFixed(1)}s · {activeProject.doc.audio.bpm} BPM
          </span>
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

        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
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

      {/* Interactive Scrub + 4-Track Waveform & EVENTS Transient Lane */}
      <div
        style={{
          position: 'relative',
          height: compact ? '16px' : '22px',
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
        title="4-Track Audio Waveform & window.EVENTS Foley Lane — click anywhere to scrub playhead"
      >
        {/*Synthesized / Uploaded Waveform Peak Bars*/}
        {audioPreview && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: '2px 4px',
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

      {/* Auto-Scrolling Horizontal Beat Filmstrip */}
      <div
        className="m2m-scroll"
        style={{
          flex: 1,
          minHeight: compact ? '90px' : '102px',
          display: 'flex',
          alignItems: 'stretch',
          gap: '8px',
          overflowX: 'auto',
          overflowY: 'hidden',
          paddingBottom: '4px',
          scrollBehavior: 'smooth',
        }}
      >
        {beats.map((beat, idx) => {
          const isSelected = idx === activeSelectedIdx;
          const floor = computeBeatReadTimeFloorSec(beat);
          const underFloor = beat.durationSec + 0.05 < floor;
          const summary = summarizeBeatPreview(beat);

          return (
            <button
              key={`${beat.id}_${idx}`}
              ref={(el) => {
                cardRefs.current[beat.id] = el;
              }}
              type="button"
              onClick={() => selectBeat(beat.id)}
              style={{
                flex: compact ? '0 0 194px' : '0 0 212px',
                minHeight: compact ? '86px' : '98px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                textAlign: 'left',
                padding: compact ? '8px 10px' : '9px 11px',
                borderRadius: 'var(--m2m-radius-md)',
                background: isSelected ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-elevated)',
                border: `1.5px solid ${
                  isSelected ? 'var(--m2m-border-accent)' : underFloor ? 'var(--m2m-warn)' : 'var(--m2m-border-subtle)'
                }`,
                color: 'var(--m2m-text-primary)',
                cursor: 'pointer',
                transition: 'border-color 140ms ease, background 140ms ease',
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
                  style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--m2m-text-brand)', whiteSpace: 'nowrap' }}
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
                  {beat.durationSec.toFixed(1)}s
                </span>
                {(() => { const status = intentLedger?.beats.find((entry) => entry.beatId === beat.id)?.status ?? 'planned'; const next = status === 'planned' ? 'in-progress' : status === 'in-progress' ? 'done' : status === 'done' ? 'owner-approved' : 'planned'; const color = status === 'owner-approved' ? 'var(--m2m-accent)' : status === 'done' ? 'var(--m2m-success-text)' : status === 'in-progress' ? 'var(--m2m-warn)' : 'var(--m2m-text-muted)'; return (<span role="button" tabIndex={0} title={`Progress: ${status}. Click to mark ${next}.`} onClick={(event) => { event.stopPropagation(); setBeatProgress(beat.id, next as typeof status); }} onKeyDown={(event) => { if (event.key === 'Enter') { event.stopPropagation(); setBeatProgress(beat.id, next as typeof status); } }} style={{ fontSize: '9px', fontWeight: 700, letterSpacing: '0.04em', color, border: `1px solid ${color}`, borderRadius: '999px', padding: '1px 6px', whiteSpace: 'nowrap', cursor: 'pointer', flexShrink: 0 }}>{status === 'owner-approved' ? '🔒 APPROVED' : status.toUpperCase()}</span>); })()}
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
          );
        })}
      </div>
    </div>
  );
};
