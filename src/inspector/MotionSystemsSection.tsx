import React, { useMemo, useRef, useState } from 'react';
import { useStudioStore } from '../store/studioStore';
import { applyMotionEasing, evaluateMotionLayer, sampleMotionChannel } from '../stage/motionEvaluator';
import {
  aspectRatioValue,
  motionChannelSchema,
  motionEasingSchema,
  type BeatNode,
  type MotionChannel,
  type MotionEasing,
  type MotionKeyframe,
  type StageLayer,
} from '../types/motionDoc';

/**
 * Phase 5 Motion Systems inspector: explicit keyframe lanes with drag-retiming and
 * frame snap, per-key easing with a live curve graph, parent rigs, path motion,
 * seeded modifiers, path morph and constraints. Every edit goes through
 * `updateSelectedLayer` (undoable) and evaluates through the one deterministic
 * evaluator shared with Stage, thumbnails, snapshots and export.
 */

const CHANNELS = motionChannelSchema.options;
const EASINGS = motionEasingSchema.options;
const MODIFIER_KINDS = ['oscillate', 'pulse', 'spin', 'drift', 'bounce'] as const;
const MODIFIER_CHANNELS = ['x', 'y', 'scale', 'rotationDeg', 'opacity'] as const;

function baseValue(layer: StageLayer, channel: MotionChannel): number {
  switch (channel) {
    case 'x': return layer.x;
    case 'y': return layer.y;
    case 'scale': return layer.scale;
    case 'rotationDeg': return layer.rotationDeg;
    case 'opacity': return layer.opacity;
    case 'widthPct': return layer.widthPct;
    case 'blurPx': return layer.blurPx ?? 0;
    case 'vectorTrimStart': return layer.vectorTrimStart ?? 0;
    case 'vectorTrimEnd': return layer.vectorTrimEnd ?? 1;
    case 'vectorRepeaterCopies': return layer.vectorRepeaterCopies ?? 1;
    case 'vectorStrokeWidth': return layer.vectorStrokeWidth ?? 2;
    case 'explodeProgress': return layer.explodeProgress ?? 0;
    case 'glbClipProgress': return layer.glbClipProgress ?? 0;
    case 'morphProgress': return layer.pathMorph?.progress ?? 0;
    case 'rot3dX': return layer.rot3dX ?? 0;
    case 'rot3dY': return layer.rot3dY ?? 0;
    case 'zDepth': return layer.zDepth || layer.z || 0; // 0 is the schema default; legacy z remains the depth fallback.
    case 'perspectivePx': return layer.perspectivePx ?? 960;
    case 'formationProgress': return layer.formationProgress ?? 0;
    case 'letterSpacingEm': return layer.letterSpacingEm ?? 0;
    case 'rot3dZ': return layer.rot3dZ ?? 0;
    case 'scrollX': return layer.scrollX ?? 0;
    case 'scrollY': return layer.scrollY ?? 0;
    case 'heightPct': return (layer.heightScale ?? 1) * 100;
    case 'cornerRadiusPx': return layer.cornerRadiusPx ?? layer.glassmorphic?.cornerRadius ?? 0;
  }
}

const num = (v: string, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export const MotionSystemsSection: React.FC<{ layer: StageLayer; beat: BeatNode }> = ({ layer, beat }) => {
  const doc = useStudioStore((s) => s.activeProject?.doc);
  const currentTimeSec = useStudioStore((s) => s.currentTimeSec);
  const seekTo = useStudioStore((s) => s.seekTo);
  const updateSelectedLayer = useStudioStore((s) => s.updateSelectedLayer);
  const beginLayerDrag = useStudioStore((s) => s.beginLayerDrag);
  const updateLayerLive = useStudioStore((s) => s.updateLayerLive);
  const commitLayerDrag = useStudioStore((s) => s.commitLayerDrag);
  const [channel, setChannel] = useState<MotionChannel>('x');
  const [selectedKeyId, setSelectedKeyId] = useState<string | null>(null);
  const laneRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const beatStart = useMemo(() => {
    if (!doc) return 0;
    let acc = 0;
    for (const b of doc.beats) { if (b.id === beat.id) break; acc += b.durationSec; }
    return acc;
  }, [doc, beat.id]);
  const localT = Math.min(beat.durationSec, Math.max(0, currentTimeSec - beatStart));
  const fps = doc?.format.fps ?? 30;
  const snap = (t: number) => Math.round(t * fps) / fps;

  const keys = layer.motionKeyframes ?? [];
  const keysFor = (ch: MotionChannel) => keys.filter((k) => k.channel === ch).slice().sort((a, b) => a.timeSec - b.timeSec);
  const selectedKey = keys.find((k) => k.id === selectedKeyId) ?? null;
  const animatedChannels = CHANNELS.filter((ch) => keys.some((k) => k.channel === ch));

  const sortKeys = (next: MotionKeyframe[]) =>
    next.slice().sort((a, b) => a.timeSec - b.timeSec || a.channel.localeCompare(b.channel));

  const writeKeys = (summary: string, next: MotionKeyframe[]) =>
    updateSelectedLayer(summary, { motionKeyframes: sortKeys(next) });

  const addKeyAtPlayhead = () => {
    const evaluated = evaluateMotionLayer(layer, localT, beat.layers, new Set(), doc ? aspectRatioValue(doc.format.aspectRatio) : 1);
    const value = sampleMotionChannel(layer, channel, localT) ?? (() => {
      const probe: StageLayer = { ...layer, motionKeyframes: [] };
      void probe;
      return baseValue(evaluated, channel);
    })();
    const id = `kf-${channel}-${Math.round(localT * 1000)}-${keys.length}`;
    const existing = keys.find((k) => k.channel === channel && Math.abs(k.timeSec - snap(localT)) < 1e-6);
    if (existing) { setSelectedKeyId(existing.id); return; }
    writeKeys(`Added ${channel} keyframe`, [...keys, { id, timeSec: Number(snap(localT).toFixed(3)), channel, value: Number(value.toFixed(3)), easing: 'easeInOut' as MotionEasing }]);
    setSelectedKeyId(id);
  };

  const patchKey = (id: string, patch: Partial<MotionKeyframe>) =>
    writeKeys('Edited keyframe', keys.map((k) => (k.id === id ? { ...k, ...patch } : k)));

  const onLanePointerDown = (event: React.PointerEvent, key: MotionKeyframe) => {
    event.preventDefault();
    event.stopPropagation();
    setSelectedKeyId(key.id);
    const lane = laneRefs.current.get(key.channel) ?? (event.currentTarget.parentElement as HTMLDivElement | null);
    if (!lane) return;
    const rect = lane.getBoundingClientRect();
    const startKeys = keys.slice();
    beginLayerDrag();
    const move = (ev: PointerEvent) => {
      const ratio = Math.min(1, Math.max(0, (ev.clientX - rect.left) / Math.max(1, rect.width)));
      const nextTime = Number(snap(ratio * beat.durationSec).toFixed(3));
      const nextKeys = sortKeys(startKeys.map((k) => (k.id === key.id ? { ...k, timeSec: nextTime } : k)));
      updateLayerLive(beat.id, layer.id, { motionKeyframes: nextKeys });
    };
    const finish = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      commitLayerDrag(`Retimed ${key.channel} keyframe`);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  };

  const seekFromLane = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    seekTo(beatStart + ratio * beat.durationSec);
  };

  const siblings = beat.layers.filter((l) => l.id !== layer.id);
  const pathCandidates = siblings.filter((l) => l.vectorPathData);
  const curvePoints = useMemo(() => {
    if (!selectedKey) return '';
    return Array.from({ length: 25 }, (_, i) => {
      const u = i / 24;
      return `${(u * 100).toFixed(1)},${(34 - applyMotionEasing(selectedKey.easing, u, 1) * 30).toFixed(1)}`;
    }).join(' ');
  }, [selectedKey]);

  const sectionStyle: React.CSSProperties = { border: '1px solid var(--m2m-border-subtle)', borderRadius: 'var(--m2m-radius-md)', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' };
  const titleStyle: React.CSSProperties = { fontSize: '11px', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--m2m-text-secondary)' };

  return (
    <div style={sectionStyle} data-motion-systems>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={titleStyle}>Motion Systems</span>
        <span className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-secondary)' }}>t {localT.toFixed(2)}s / {beat.durationSec.toFixed(1)}s</span>
      </div>

      {/* Keyframe lanes */}
      <div>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          <select className="m2m-select" value={channel} onChange={(e) => setChannel(e.target.value as MotionChannel)} style={{ flex: 1 }}>
            {CHANNELS.map((ch) => <option key={ch} value={ch}>{ch}</option>)}
          </select>
          <button type="button" className="m2m-btn" onClick={addKeyAtPlayhead}>+ Key at playhead</button>
        </div>
        {/* Dedicated Beat Seek Bar */}
        <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-xs)', color: 'var(--m2m-text-secondary)', minWidth: '28px' }}>0.0s</span>
          <input
            type="range"
            min={0}
            max={Math.max(0.1, beat.durationSec)}
            step={1 / Math.max(1, fps)}
            value={localT}
            aria-label="Seek within beat"
            onChange={(e) => seekTo(beatStart + Number(e.target.value))}
            style={{ flex: 1, margin: 0, cursor: 'pointer', accentColor: 'var(--m2m-accent)' }}
          />
          <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-xs)', color: 'var(--m2m-text-secondary)', minWidth: '30px', textAlign: 'right' }}>{beat.durationSec.toFixed(1)}s</span>
        </div>

        {/* Keyframe Channel Lanes (left label column + aligned right track) */}
        <div style={{ marginTop: '6px', background: 'var(--m2m-bg-panel)', borderRadius: '6px', border: '1px solid var(--m2m-border-subtle)', padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {(animatedChannels.length ? animatedChannels : [channel]).map((ch) => (
            <div key={ch} style={{ display: 'flex', alignItems: 'center', gap: '6px', height: '20px' }}>
              <span className="m2m-mono" style={{ width: '64px', flexShrink: 0, fontSize: 'var(--m2m-font-xs)', color: 'var(--m2m-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={ch}>{ch}</span>
              <div
                ref={(el) => {
                  if (el) laneRefs.current.set(ch, el);
                  else laneRefs.current.delete(ch);
                }}
                onClick={seekFromLane}
                style={{ position: 'relative', flex: 1, height: '100%', cursor: 'crosshair', display: 'flex', alignItems: 'center' }}
              >
                <div style={{ position: 'absolute', left: 0, right: 0, height: '2px', background: 'var(--m2m-border-subtle)', borderRadius: '999px' }} />
                <div style={{ position: 'absolute', top: 1, bottom: 1, left: `${(localT / Math.max(0.01, beat.durationSec)) * 100}%`, width: '1.5px', background: 'var(--m2m-accent)', pointerEvents: 'none' }} />
                {keysFor(ch).map((key) => (
                  <button
                    key={key.id}
                    type="button"
                    title={`${ch} @ ${key.timeSec.toFixed(2)}s = ${key.value}`}
                    onClick={(e) => { e.stopPropagation(); setSelectedKeyId(key.id); }}
                    onPointerDown={(e) => onLanePointerDown(e, key)}
                    style={{ position: 'absolute', top: '50%', left: `calc(${(key.timeSec / Math.max(0.01, beat.durationSec)) * 100}% - 5px)`, width: '10px', height: '10px', transform: 'translateY(-50%) rotate(45deg)', border: selectedKeyId === key.id ? '2px solid var(--m2m-accent)' : '1px solid var(--m2m-text-secondary)', background: 'var(--m2m-bg-surface)', cursor: 'ew-resize', padding: 0 }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div style={{ fontSize: '10px', color: 'var(--m2m-text-secondary)', marginTop: '4px' }}>Drag diamonds to retime (frame-snapped). Scrub slider or click track to seek.</div>
      </div>

      {/* Selected key editor + interactive Bezier Speed-Graph */}
      {selectedKey && (() => {
        const bez = selectedKey.bezier ?? [0.22, 1, 0.36, 1];
        const w = 136;
        const h = 86;
        const pad = 12;
        const toSvgX = (x: number) => pad + x * (w - pad * 2);
        const toSvgY = (y: number) => h - pad - y * (h - pad * 2) * 0.72 - 8;
        const p0x = toSvgX(0), p0y = toSvgY(0);
        const p1x = toSvgX(bez[0]), p1y = toSvgY(bez[1]);
        const p2x = toSvgX(bez[2]), p2y = toSvgY(bez[3]);
        const p3x = toSvgX(1), p3y = toSvgY(1);
        const dragHandle = (handleIdx: 1 | 2, ev: React.PointerEvent<SVGCircleElement>) => {
          ev.stopPropagation();
          ev.preventDefault();
          const svgEl = ev.currentTarget.ownerSVGElement;
          if (!svgEl) return;
          const rect = svgEl.getBoundingClientRect();
          const startKeys = keys.slice();
          beginLayerDrag();
          const onMove = (m: PointerEvent) => {
            const nx = Math.max(0, Math.min(1, Number(((m.clientX - rect.left - pad) / Math.max(1, w - pad * 2)).toFixed(2))));
            const ny = Math.max(-0.5, Math.min(1.5, Number(((h - pad - 8 - (m.clientY - rect.top)) / Math.max(1, (h - pad * 2) * 0.72)).toFixed(2))));
            const nextBez: [number, number, number, number] = handleIdx === 1 ? [nx, ny, bez[2], bez[3]] : [bez[0], bez[1], nx, ny];
            const nextKeys = sortKeys(startKeys.map((k) => (k.id === selectedKey.id ? { ...k, bezier: nextBez } : k)));
            updateLayerLive(beat.id, layer.id, { motionKeyframes: nextKeys });
          };
          const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            commitLayerDrag('Adjusted keyframe easing curve');
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
          window.addEventListener('pointercancel', onUp);
        };
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px', gap: '8px', alignItems: 'start' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                <label className="m2m-label">Time (s)
                  <input className="m2m-input" type="number" step="0.05" min={0} max={beat.durationSec} value={selectedKey.timeSec} onChange={(e) => patchKey(selectedKey.id, { timeSec: num(e.target.value, selectedKey.timeSec) })} />
                </label>
                <label className="m2m-label">Value
                  <input className="m2m-input" type="number" step="0.1" value={selectedKey.value} onChange={(e) => patchKey(selectedKey.id, { value: num(e.target.value, selectedKey.value) })} />
                </label>
                <label className="m2m-label" style={{ gridColumn: '1 / -1' }}>Easing (to next key)
                  <select className="m2m-select" value={selectedKey.easing} onChange={(e) => patchKey(selectedKey.id, { easing: e.target.value as MotionEasing, bezier: undefined })}>
                    {EASINGS.map((ez) => <option key={ez} value={ez}>{ez}</option>)}
                  </select>
                </label>
                <button type="button" className="m2m-btn" style={{ gridColumn: '1 / -1' }} onClick={() => { writeKeys('Deleted keyframe', keys.filter((k) => k.id !== selectedKey.id)); setSelectedKeyId(null); }}>Delete key</button>
              </div>
              <svg width={w} height={h} style={{ background: 'var(--m2m-bg-panel)', borderRadius: '6px', border: '1px solid var(--m2m-border-subtle)', touchAction: 'none' }} aria-label="Easing curve">
                <line x1={p0x} y1={p0y} x2={p3x} y2={p3y} stroke="var(--m2m-border-subtle)" strokeDasharray="2 2" strokeWidth="1" />
                <line x1={p0x} y1={p0y} x2={p1x} y2={p1y} stroke="var(--m2m-text-muted)" strokeWidth="1" />
                <line x1={p3x} y1={p3y} x2={p2x} y2={p2y} stroke="var(--m2m-text-muted)" strokeWidth="1" />
                {selectedKey.bezier ? (
                  <path d={`M ${p0x} ${p0y} C ${p1x} ${p1y}, ${p2x} ${p2y}, ${p3x} ${p3y}`} fill="none" stroke="var(--m2m-accent)" strokeWidth="2" />
                ) : (
                  <polyline points={curvePoints} fill="none" stroke="var(--m2m-accent)" strokeWidth="1.8" />
                )}
                <circle cx={p1x} cy={p1y} r={4.5} fill="var(--m2m-accent)" style={{ cursor: 'grab' }} onPointerDown={(e) => dragHandle(1, e)} />
                <circle cx={p2x} cy={p2y} r={4.5} fill="var(--m2m-secondary, var(--m2m-accent))" style={{ cursor: 'grab' }} onPointerDown={(e) => dragHandle(2, e)} />
              </svg>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px' }}>
              {(
                [
                  ['Snap', [0.16, 1, 0.3, 1]],
                  ['Overshoot', [0.34, 1.45, 0.64, 1]],
                  ['Whip', [0.85, 0, 0.15, 1]],
                  ['Smooth', [0.4, 0, 0.2, 1]],
                ] as const
              ).map(([label, tuple]) => (
                <button key={label} type="button" className="m2m-btn" style={{ height: '22px', fontSize: '10px', padding: '0 4px', justifyContent: 'center' }} onClick={() => patchKey(selectedKey.id, { bezier: [...tuple] })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Parent rig */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
        <label className="m2m-label" style={{ gridColumn: '1 / -1' }}>Parent layer
          <select className="m2m-select" value={layer.parentLayerId ?? ''} onChange={(e) => updateSelectedLayer('Set motion parent', { parentLayerId: e.target.value || undefined })}>
            <option value="">(none)</option>
            {siblings.map((l) => <option key={l.id} value={l.id}>{l.name} · {l.kind}</option>)}
          </select>
        </label>
        <label className="m2m-check"><input type="checkbox" checked={layer.parentFollow?.rotation !== false} onChange={(e) => updateSelectedLayer('Toggled parent rotation follow', { parentFollow: { rotation: e.target.checked, scale: layer.parentFollow?.scale !== false, lagSec: layer.parentFollow?.lagSec ?? 0 } })} /> Follow rotation</label>
        <label className="m2m-check"><input type="checkbox" checked={layer.parentFollow?.scale !== false} onChange={(e) => updateSelectedLayer('Toggled parent scale follow', { parentFollow: { rotation: layer.parentFollow?.rotation !== false, scale: e.target.checked, lagSec: layer.parentFollow?.lagSec ?? 0 } })} /> Follow scale</label>
        {layer.parentLayerId && (
          <label className="m2m-label" style={{ gridColumn: '1 / -1' }}>Follow-through lag (s)
            <input className="m2m-input" type="number" step="0.02" min={0} max={0.6} value={layer.parentFollow?.lagSec ?? 0} onChange={(e) => updateSelectedLayer('Edited follow-through lag', { parentFollow: { rotation: layer.parentFollow?.rotation !== false, scale: layer.parentFollow?.scale !== false, lagSec: Math.max(0, Math.min(0.6, num(e.target.value, 0))) } })} />
          </label>
        )}
      </div>

      {/* Path motion */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
        <label className="m2m-label" style={{ gridColumn: '1 / -1' }}>Follow path layer
          <select className="m2m-select" value={layer.pathMotion?.pathLayerId ?? ''} onChange={(e) => updateSelectedLayer('Set path motion', { pathMotion: e.target.value ? { pathLayerId: e.target.value, startSec: 0, durationSec: Math.min(beat.durationSec, 2), startProgress: 0, endProgress: 1, orientToPath: false, easing: 'linear' } : undefined })}>
            <option value="">(none)</option>
            {pathCandidates.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        {layer.pathMotion && (<>
          <label className="m2m-label">Start (s)<input className="m2m-input" type="number" step="0.1" min={0} value={layer.pathMotion.startSec} onChange={(e) => updateSelectedLayer('Edited path motion', { pathMotion: { ...layer.pathMotion!, startSec: num(e.target.value, 0) } })} /></label>
          <label className="m2m-label">Duration (s)<input className="m2m-input" type="number" step="0.1" min={0.1} value={layer.pathMotion.durationSec} onChange={(e) => updateSelectedLayer('Edited path motion', { pathMotion: { ...layer.pathMotion!, durationSec: Math.max(0.1, num(e.target.value, 1)) } })} /></label>
          <label className="m2m-label">From<input className="m2m-input" type="number" step="0.05" min={0} max={1} value={layer.pathMotion.startProgress} onChange={(e) => updateSelectedLayer('Edited path motion', { pathMotion: { ...layer.pathMotion!, startProgress: num(e.target.value, 0) } })} /></label>
          <label className="m2m-label">To<input className="m2m-input" type="number" step="0.05" min={0} max={1} value={layer.pathMotion.endProgress} onChange={(e) => updateSelectedLayer('Edited path motion', { pathMotion: { ...layer.pathMotion!, endProgress: num(e.target.value, 1) } })} /></label>
          <label className="m2m-check"><input type="checkbox" checked={layer.pathMotion.orientToPath} onChange={(e) => updateSelectedLayer('Toggled path orientation', { pathMotion: { ...layer.pathMotion!, orientToPath: e.target.checked } })} /> Orient to path</label>
        </>)}
      </div>

      {/* Modifiers */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={titleStyle}>Seeded modifiers</span>
          <button type="button" className="m2m-btn" onClick={() => updateSelectedLayer('Added motion modifier', { motionModifiers: [...(layer.motionModifiers ?? []), { id: `mod-${(layer.motionModifiers ?? []).length + 1}-${layer.id.slice(0, 6)}`, kind: 'oscillate' as const, channel: 'y' as const, amplitude: 3, frequencyHz: 0.5, phaseDeg: 0, seed: 7 }] })}>+ Modifier</button>
        </div>
        {(layer.motionModifiers ?? []).map((mod) => (
          <div key={mod.id} style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px', padding: '6px', borderRadius: '6px', background: 'var(--m2m-bg-panel)', border: '1px solid var(--m2m-border-subtle)' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: '5px' }}>
              <select className="m2m-select" value={mod.kind} onChange={(e) => updateSelectedLayer('Edited modifier', { motionModifiers: (layer.motionModifiers ?? []).map((m) => m.id === mod.id ? { ...m, kind: e.target.value as typeof mod.kind } : m) })}>{MODIFIER_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select>
              <select className="m2m-select" value={mod.channel} onChange={(e) => updateSelectedLayer('Edited modifier', { motionModifiers: (layer.motionModifiers ?? []).map((m) => m.id === mod.id ? { ...m, channel: e.target.value as typeof mod.channel } : m) })}>{MODIFIER_CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}</select>
              <input className="m2m-input" type="number" step="0.5" value={mod.amplitude} title="Amplitude" onChange={(e) => updateSelectedLayer('Edited modifier', { motionModifiers: (layer.motionModifiers ?? []).map((m) => m.id === mod.id ? { ...m, amplitude: num(e.target.value, m.amplitude) } : m) })} />
              <button type="button" className="m2m-icon-btn" onClick={() => updateSelectedLayer('Removed modifier', { motionModifiers: (layer.motionModifiers ?? []).filter((m) => m.id !== mod.id) })}>×</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '5px' }}>
              <label className="m2m-label">Freq (Hz)<input className="m2m-input" type="number" step="0.1" min={0.05} max={12} value={mod.frequencyHz} onChange={(e) => updateSelectedLayer('Edited modifier frequency', { motionModifiers: (layer.motionModifiers ?? []).map((m) => m.id === mod.id ? { ...m, frequencyHz: Math.max(0.05, num(e.target.value, m.frequencyHz)) } : m) })} /></label>
              <label className="m2m-label">Phase (°)<input className="m2m-input" type="number" step="15" min={-360} max={360} value={mod.phaseDeg} onChange={(e) => updateSelectedLayer('Edited modifier phase', { motionModifiers: (layer.motionModifiers ?? []).map((m) => m.id === mod.id ? { ...m, phaseDeg: num(e.target.value, m.phaseDeg) } : m) })} /></label>
              <label className="m2m-label">Seed<input className="m2m-input" type="number" step="1" min={0} max={9999} value={mod.seed} onChange={(e) => updateSelectedLayer('Edited modifier seed', { motionModifiers: (layer.motionModifiers ?? []).map((m) => m.id === mod.id ? { ...m, seed: Math.round(num(e.target.value, m.seed)) } : m) })} /></label>
            </div>
          </div>
        ))}
      </div>

      {/* Audio reactivity */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
        <span style={{ ...titleStyle, gridColumn: '1 / -1' }}>Audio reactivity</span>
        <label className="m2m-label">Amount
          <input className="m2m-input" type="number" step="0.05" min={0} max={0.5} value={layer.audioReactive?.amount ?? 0} onChange={(e) => {
            const amount = Math.max(0, Math.min(0.5, num(e.target.value, 0)));
            updateSelectedLayer('Edited audio reactivity amount', { audioReactive: { amount, band: layer.audioReactive?.band ?? 'full', targetChannel: layer.audioReactive?.targetChannel ?? 'scale' } });
          }} />
        </label>
        <label className="m2m-label">Band
          <select className="m2m-select" value={layer.audioReactive?.band ?? 'full'} onChange={(e) => updateSelectedLayer('Edited audio reactivity band', { audioReactive: { amount: layer.audioReactive?.amount ?? 0.5, band: e.target.value as 'full' | 'bass' | 'transient', targetChannel: layer.audioReactive?.targetChannel ?? 'scale' } })}>
            <option value="full">full</option>
            <option value="bass">bass (≤180Hz)</option>
            <option value="transient">transient</option>
          </select>
        </label>
        <label className="m2m-label">Channel
          <select className="m2m-select" value={layer.audioReactive?.targetChannel ?? 'scale'} onChange={(e) => updateSelectedLayer('Edited audio reactivity channel', { audioReactive: { amount: layer.audioReactive?.amount ?? 0.5, band: layer.audioReactive?.band ?? 'full', targetChannel: e.target.value as 'scale' | 'y' | 'opacity' | 'rotationDeg' | 'vectorStrokeWidth' } })}>
            <option value="scale">scale</option>
            <option value="y">y</option>
            <option value="opacity">opacity</option>
            <option value="rotationDeg">rotationDeg</option>
            <option value="vectorStrokeWidth">vectorStrokeWidth</option>
          </select>
        </label>
      </div>

      {/* Morph + constraints */}
      {layer.kind === 'vector' && layer.vectorPathData && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          <span style={{ ...titleStyle, gridColumn: '1 / -1' }}>Path morph</span>
          <button type="button" className="m2m-btn" onClick={() => updateSelectedLayer('Set morph target to current path', { pathMorph: { targetPathData: layer.vectorPathData!, progress: layer.pathMorph?.progress ?? 0, samplePoints: layer.pathMorph?.samplePoints ?? 48 } })}>Capture path as target</button>
          <button type="button" className="m2m-btn" onClick={() => updateSelectedLayer('Cleared path morph', { pathMorph: undefined })}>Clear morph</button>
          {pathCandidates.some((c) => Boolean(c.vectorPathData)) && (
            <label className="m2m-label" style={{ gridColumn: '1 / -1' }}>Copy target from vector layer
              <select className="m2m-select" value="" onChange={(e) => {
                const target = pathCandidates.find((c) => c.id === e.target.value);
                if (target?.vectorPathData) {
                  updateSelectedLayer('Copied path morph target', { pathMorph: { targetPathData: target.vectorPathData, progress: layer.pathMorph?.progress ?? 0, samplePoints: layer.pathMorph?.samplePoints ?? 48 } });
                }
              }}>
                <option value="">Choose sibling vector...</option>
                {pathCandidates.filter((c) => Boolean(c.vectorPathData)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          {layer.pathMorph && (<>
            <label className="m2m-label">Progress<input className="m2m-input" type="range" min={0} max={1} step={0.02} value={layer.pathMorph.progress} onChange={(e) => updateSelectedLayer('Edited morph progress', { pathMorph: { ...layer.pathMorph!, progress: num(e.target.value, 0) } })} /></label>
            <label className="m2m-label">Samples<input className="m2m-input" type="number" min={4} max={256} step={4} value={layer.pathMorph.samplePoints} onChange={(e) => updateSelectedLayer('Edited morph samples', { pathMorph: { ...layer.pathMorph!, samplePoints: Math.round(num(e.target.value, 48)) } })} /></label>
          </>)}
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
        <span style={{ ...titleStyle, gridColumn: '1 / -1' }}>Constraints</span>
        {(['minX', 'maxX', 'minY', 'maxY', 'minScale', 'maxScale'] as const).map((field) => (
          <label key={field} className="m2m-label">{field}
            <input className="m2m-input" type="number" step="1" value={layer.motionConstraints?.[field] ?? ''} placeholder="—" onChange={(e) => updateSelectedLayer('Edited motion constraints', { motionConstraints: { ...(layer.motionConstraints ?? {}), [field]: e.target.value === '' ? undefined : num(e.target.value, 0) } })} />
          </label>
        ))}
      </div>
    </div>
  );
};
