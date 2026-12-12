import React from 'react';
import { useStudioStore } from '../store/studioStore';

/** Minimal beat navigation for Build mode: select + play from here; full
 * timeline editing stays in Editor mode (optional). */
export const BuildBeatStrip: React.FC = () => {
  const beats = useStudioStore((s) => s.activeProject?.doc.beats ?? []);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const selectBeat = useStudioStore((s) => s.selectBeat);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const togglePlaying = useStudioStore((s) => s.togglePlaying);
  if (!beats.length) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 10px', overflowX: 'auto', background: 'var(--m2m-bg-panel)', borderTop: '1px solid var(--m2m-border-subtle)' }}>
      <button type="button" className="m2m-btn" onClick={() => togglePlaying()} aria-label={isPlaying ? 'Pause preview' : 'Play preview'}>{isPlaying ? 'Pause' : 'Play'}</button>
      {beats.map((beat, i) => (
        <button key={beat.id} type="button" className={beat.id === selectedBeatId ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'} onClick={() => selectBeat(beat.id)} title={`${beat.displayName || beat.role} · ${beat.durationSec}s`}>
          {i + 1}. {beat.displayName || beat.role}
        </button>
      ))}
      <span className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-secondary)', marginLeft: 'auto', flexShrink: 0 }}>Full timeline in Editor (optional)</span>
    </div>
  );
};
