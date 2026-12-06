import React from 'react';
import type { MediaAspectRatio, MediaFit, MediaShape, StageLayer } from '../types/motionDoc';

interface MediaSlotControlsProps {
  layer: StageLayer;
  onPatch: (patch: Partial<StageLayer>) => void;
  compact?: boolean;
}

const FIT_OPTIONS: ReadonlyArray<{ value: MediaFit; label: string }> = [
  { value: 'cover', label: 'Cover / Crop' },
  { value: 'contain', label: 'Fit / Contain' },
  { value: 'fill', label: 'Stretch' },
];

const RATIO_OPTIONS: ReadonlyArray<{ value: MediaAspectRatio; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: '1:1', label: '1:1 Square' },
  { value: '16:9', label: '16:9 Wide' },
  { value: '9:16', label: '9:16 Portrait' },
  { value: '4:3', label: '4:3 Classic' },
  { value: '4:5', label: '4:5 Social' },
];

const SHAPE_OPTIONS: ReadonlyArray<{ value: MediaShape; label: string }> = [
  { value: 'rounded', label: 'Rounded' },
  { value: 'rect', label: 'Rectangle' },
  { value: 'circle', label: 'Circle' },
  { value: 'pill', label: 'Pill' },
  { value: 'squircle', label: 'Squircle' },
  { value: 'hexagon', label: 'Hexagon' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'star', label: 'Star' },
  { value: 'arch', label: 'Arch' },
];

export const MediaSlotControls: React.FC<MediaSlotControlsProps> = ({ layer, onPatch, compact = false }) => {
  const fit = layer.mediaFit ?? 'cover';
  const shape = layer.mediaShape ?? 'rounded';
  const ratio = layer.mediaAspectRatio ?? 'auto';
  const cornerRadius = layer.mediaCornerRadius ?? 16;
  const zoom = layer.mediaZoom ?? 1;
  const ox = layer.mediaOffsetX ?? 0;
  const oy = layer.mediaOffsetY ?? 0;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? '6px' : '8px',
        padding: compact ? '7px' : '9px',
        borderRadius: 'var(--m2m-radius-sm)',
        background: 'var(--m2m-bg-inset)',
        border: '1px solid var(--m2m-border-subtle)',
      }}
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '5px' }}>
        <label style={{ fontSize: '10px', color: 'var(--m2m-text-secondary)', display: 'flex', flexDirection: 'column', gap: '3px' }}>
          <span>Fit</span>
          <select
            className="m2m-select"
            style={{ fontSize: '11px', padding: '3px 5px' }}
            value={fit}
            onChange={(e) => onPatch({ mediaFit: e.target.value as MediaFit })}
          >
            {FIT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </label>

        <label style={{ fontSize: '10px', color: 'var(--m2m-text-secondary)', display: 'flex', flexDirection: 'column', gap: '3px' }}>
          <span>Ratio</span>
          <select
            className="m2m-select"
            style={{ fontSize: '11px', padding: '3px 5px' }}
            value={ratio}
            onChange={(e) => onPatch({ mediaAspectRatio: e.target.value as MediaAspectRatio })}
          >
            {RATIO_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </label>

        <label style={{ fontSize: '10px', color: 'var(--m2m-text-secondary)', display: 'flex', flexDirection: 'column', gap: '3px' }}>
          <span>Shape</span>
          <select
            className="m2m-select"
            style={{ fontSize: '11px', padding: '3px 5px' }}
            value={shape}
            onChange={(e) => {
              const nextShape = e.target.value as MediaShape;
              if (nextShape === 'circle' || nextShape === 'star' || nextShape === 'hexagon' || nextShape === 'diamond') {
                onPatch({ mediaShape: nextShape, mediaAspectRatio: '1:1', heightScale: 1 });
              } else if (nextShape === 'arch' || nextShape === 'squircle') {
                onPatch({ mediaShape: nextShape, mediaAspectRatio: 'auto', heightScale: 1 });
              } else {
                onPatch({ mediaShape: nextShape });
              }
            }}
          >
            {SHAPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </label>
      </div>

      {(shape === 'rounded' || shape === 'squircle') && (
        <label style={{ fontSize: '10px', color: 'var(--m2m-text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ minWidth: '58px' }}>Radius {cornerRadius}px</span>
          <input
            type="range"
            min={0}
            max={80}
            step={1}
            value={cornerRadius}
            onChange={(e) => onPatch({ mediaCornerRadius: Number(e.target.value) })}
            style={{ flex: 1 }}
          />
        </label>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <label style={{ flex: 1, fontSize: '10px', color: 'var(--m2m-text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ minWidth: '58px' }}>Scale {zoom.toFixed(2)}x</span>
          <input
            type="range"
            min={0.5}
            max={3}
            step={0.05}
            value={zoom}
            onChange={(e) => onPatch({ mediaZoom: Number(e.target.value) })}
            style={{ flex: 1 }}
          />
        </label>
        <button
          type="button"
          className="m2m-btn"
          style={{ fontSize: '10px', padding: '2px 6px' }}
          title="Reset scale and focal center"
          onClick={() => onPatch({ mediaZoom: 1, mediaOffsetX: 0, mediaOffsetY: 0 })}
        >
          Center
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
        <label style={{ fontSize: '10px', color: 'var(--m2m-text-secondary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
          <span style={{ minWidth: '40px' }}>Pan X {ox}%</span>
          <input
            type="range"
            min={-50}
            max={50}
            step={1}
            value={ox}
            onChange={(e) => onPatch({ mediaOffsetX: Number(e.target.value) })}
            style={{ flex: 1, minWidth: 0 }}
          />
        </label>
        <label style={{ fontSize: '10px', color: 'var(--m2m-text-secondary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
          <span style={{ minWidth: '40px' }}>Pan Y {oy}%</span>
          <input
            type="range"
            min={-50}
            max={50}
            step={1}
            value={oy}
            onChange={(e) => onPatch({ mediaOffsetY: Number(e.target.value) })}
            style={{ flex: 1, minWidth: 0 }}
          />
        </label>
      </div>
    </div>
  );
};
