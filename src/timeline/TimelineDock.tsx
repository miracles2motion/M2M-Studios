import React from 'react';
import { ArrowLeft, ArrowRight, Copy, Plus, Sparkles, Trash2 } from 'lucide-react';
import { computeBeatReadTimeFloorSec } from '../ops/lintMotionDoc';
import { useStudioStore } from '../store/studioStore';

interface TimelineDockProps {
  compact?: boolean;
}

export const TimelineDock: React.FC<TimelineDockProps> = ({ compact = false }) => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const currentTimeSec = useStudioStore((s) => s.currentTimeSec);
  const selectBeat = useStudioStore((s) => s.selectBeat);
  const seekTo = useStudioStore((s) => s.seekTo);
  const addBeatAfterSelected = useStudioStore((s) => s.addBeatAfterSelected);
  const duplicateSelectedBeat = useStudioStore((s) => s.duplicateSelectedBeat);
  const deleteSelectedBeat = useStudioStore((s) => s.deleteSelectedBeat);
  const moveSelectedBeat = useStudioStore((s) => s.moveSelectedBeat);
  const autoFixReadTimeFloors = useStudioStore((s) => s.autoFixReadTimeFloors);
  const qaReport = useStudioStore((s) => s.qaReport);

  if (!activeProject) return null;
  const { beats } = activeProject.doc;
  const totalSec = beats.reduce((acc, b) => acc + b.durationSec, 0);
  const playheadPct = totalSec > 0 ? Math.min(100, (currentTimeSec / totalSec) * 100) : 0;

  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        padding: compact ? '10px 12px' : '12px 16px',
        gap: '10px',
        background: 'var(--m2m-bg-surface)',
      }}
    >
      {/* Top Timeline Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span className="m2m-label">BEAT TIMELINE ({beats.length} SHOTS)</span>
          <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>
            Total {totalSec.toFixed(1)}s · {activeProject.doc.audio.bpm} BPM
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {qaReport && qaReport.score < 100 && (
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ padding: '4px 9px', fontSize: '11px', color: 'var(--m2m-warn)', borderColor: 'var(--m2m-warn)' }}
              onClick={autoFixReadTimeFloors}
              title="Auto-heal beat read-time floors & camera clamps"
            >
              <Sparkles size={12} /> Auto-Heal QA
            </button>
          )}
          <button
            type="button"
            className="m2m-btn"
            style={{ padding: '4px 8px', fontSize: '12px' }}
            onClick={() => moveSelectedBeat(-1)}
            title="Move Beat Earlier"
          >
            <ArrowLeft size={13} />
          </button>
          <button
            type="button"
            className="m2m-btn"
            style={{ padding: '4px 8px', fontSize: '12px' }}
            onClick={() => moveSelectedBeat(1)}
            title="Move Beat Later"
          >
            <ArrowRight size={13} />
          </button>
          <button
            type="button"
            className="m2m-btn"
            style={{ padding: '4px 9px', fontSize: '12px' }}
            onClick={duplicateSelectedBeat}
            title="Duplicate Selected Beat"
          >
            <Copy size={13} />
          </button>
          <button
            type="button"
            className="m2m-btn"
            style={{ padding: '4px 9px', fontSize: '12px' }}
            onClick={deleteSelectedBeat}
            disabled={beats.length <= 1}
            title="Delete Selected Beat"
          >
            <Trash2 size={13} />
          </button>
          <button
            type="button"
            className="m2m-btn m2m-btn-primary"
            style={{ padding: '4px 10px', fontSize: '12px' }}
            onClick={addBeatAfterSelected}
          >
            <Plus size={13} /> Beat
          </button>
        </div>
      </div>

      {/* Scrub Ruler */}
      <div
        style={{
          position: 'relative',
          height: '14px',
          borderRadius: 'var(--m2m-radius-pill)',
          background: 'var(--m2m-bg-inset)',
          border: '1px solid var(--m2m-border-subtle)',
          cursor: 'pointer',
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
            top: '1px',
            width: '10px',
            height: '10px',
            borderRadius: '50%',
            background: 'var(--m2m-timeline-playhead)',
          }}
        />
      </div>

      {/* Horizontal Beat Strip */}
      <div
        className="m2m-scroll"
        style={{
          flex: 1,
          display: 'flex',
          gap: '8px',
          overflowX: 'auto',
          overflowY: 'hidden',
          paddingBottom: '4px',
        }}
      >
        {beats.map((beat, idx) => {
          const isSelected = beat.id === selectedBeatId;
          const floor = computeBeatReadTimeFloorSec(beat);
          const underFloor = beat.durationSec + 0.05 < floor;
          const flexWeight = Math.max(1.2, beat.durationSec);

          return (
            <button
              key={beat.id}
              type="button"
              onClick={() => selectBeat(beat.id)}
              style={{
                flex: compact ? '0 0 185px' : `${flexWeight} 0 165px`,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                textAlign: 'left',
                padding: '9px 11px',
                borderRadius: 'var(--m2m-radius-md)',
                background: isSelected ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-elevated)',
                border: `1px solid ${
                  isSelected ? 'var(--m2m-accent)' : underFloor ? 'var(--m2m-warn)' : 'var(--m2m-border-subtle)'
                }`,
                color: 'var(--m2m-text-primary)',
                cursor: 'pointer',
                transition: 'border-color 140ms ease, background 140ms ease',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '6px' }}>
                <span className="m2m-mono" style={{ fontSize: '11px', fontWeight: 700, color: 'var(--m2m-accent)' }}>
                  0{idx + 1} · {beat.role.toUpperCase()}
                </span>
                <span
                  className="m2m-mono"
                  style={{
                    fontSize: '11px',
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
                  color: 'var(--m2m-text-primary)',
                  overflow: 'hidden',
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  margin: '4px 0',
                }}
              >
                {beat.headline.replace(/[*~/]/g, '')}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: '100%',
                  fontSize: '10px',
                  color: 'var(--m2m-text-muted)',
                  fontFamily: 'var(--m2m-font-mono)',
                }}
              >
                <span>{beat.cardWidget === 'none' ? beat.layout : beat.cardWidget}</span>
                <span>→ {beat.transitionOut.slice(0, 12)}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
