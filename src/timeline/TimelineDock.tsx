import React, { useEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight, Copy, Plus, Sparkles, Trash2 } from 'lucide-react';
import { computeBeatReadTimeFloorSec } from '../ops/lintMotionDoc';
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
  const seekTo = useStudioStore((s) => s.seekTo);
  const addBeatAfterSelected = useStudioStore((s) => s.addBeatAfterSelected);
  const duplicateSelectedBeat = useStudioStore((s) => s.duplicateSelectedBeat);
  const deleteSelectedBeat = useStudioStore((s) => s.deleteSelectedBeat);
  const moveSelectedBeat = useStudioStore((s) => s.moveSelectedBeat);
  const autoFixReadTimeFloors = useStudioStore((s) => s.autoFixReadTimeFloors);
  const qaReport = useStudioStore((s) => s.qaReport);

  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});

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

  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        padding: compact ? '8px 12px' : '10px 16px',
        gap: '8px',
        background: 'var(--m2m-bg-surface)',
      }}
    >
      {/* Top Timeline Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="m2m-label" style={{ marginBottom: 0 }}>
            TIMELINE ({beats.length} {beats.length === 1 ? 'BEAT' : 'BEATS'})
          </span>
          <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>
            {totalSec.toFixed(1)}s · {activeProject.doc.audio.bpm} BPM
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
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

      {/* Interactive Scrub Ruler */}
      <div
        style={{
          position: 'relative',
          height: '12px',
          borderRadius: 'var(--m2m-radius-pill)',
          background: 'var(--m2m-bg-inset)',
          border: '1px solid var(--m2m-border-subtle)',
          cursor: 'pointer',
          flexShrink: 0,
        }}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          seekTo(ratio * totalSec);
        }}
        title="Click anywhere on ruler to scrub playhead"
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: `${playheadPct}%`,
            borderRadius: 'var(--m2m-radius-pill)',
            background: 'var(--m2m-accent-soft)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: `calc(${playheadPct}% - 5px)`,
            top: '0px',
            width: '10px',
            height: '10px',
            borderRadius: '50%',
            background: 'var(--m2m-timeline-playhead)',
          }}
        />
      </div>

      {/* Auto-Scrolling Horizontal Beat Filmstrip */}
      <div
        className="m2m-scroll"
        style={{
          flex: 1,
          display: 'flex',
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
                flex: compact ? '0 0 192px' : '0 0 205px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                textAlign: 'left',
                padding: '9px 11px',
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
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '6px' }}>
                <span className="m2m-mono" style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--m2m-text-brand)' }}>
                  0{idx + 1} · {beat.role.toUpperCase()}
                </span>
                <span
                  className="m2m-mono"
                  style={{
                    fontSize: '10.5px',
                    color: underFloor ? 'var(--m2m-warn)' : 'var(--m2m-text-secondary)',
                  }}
                >
                  {beat.durationSec.toFixed(1)}s
                </span>
              </div>

              <div
                style={{
                  fontSize: '12px',
                  lineHeight: 1.32,
                  color: beat.layers.length === 0 ? 'var(--m2m-text-muted)' : 'var(--m2m-text-primary)',
                  overflow: 'hidden',
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  margin: '4px 0',
                }}
              >
                {summary}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px',
                  width: '100%',
                  fontSize: '10px',
                  color: 'var(--m2m-text-muted)',
                  fontFamily: 'var(--m2m-font-mono)',
                }}
              >
                <span>{beat.layers.length} {beat.layers.length === 1 ? 'layer' : 'layers'}</span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
