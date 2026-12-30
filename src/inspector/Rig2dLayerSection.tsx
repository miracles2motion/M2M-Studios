import React, { useState } from 'react';
import type { StageLayer } from '../types/motionDoc';
import { Rig2dStudio } from '../stage/rig2d/Rig2dStudio';

/**
 * v0.16.1 (Living 2.5D Phase 2): Inspector section for `kind: 'rig2d'`
 * layers — param sliders writing `rig2dParamValues` through the Undoable
 * patchLayer channel, an XY head-turn mini-pad, and the Rig2dStudio entry.
 */

export interface Rig2dLayerSectionProps {
  layer: StageLayer;
  updateLayer: (summary: string, patch: Partial<StageLayer>) => void;
}

export function Rig2dLayerSection({ layer, updateLayer }: Rig2dLayerSectionProps) {
  const rig = layer.meshRig2d;
  const [studioOpen, setStudioOpen] = useState(false);
  if (!rig) return null;
  const defs = new Map(rig.params.map((p) => [p.id, p] as const));
  const valueOf = (id: string) => layer.rig2dParamValues?.[id] ?? defs.get(id)?.defaultValue ?? 0;
  const setParam = (id: string, v: number) => {
    const def = defs.get(id);
    const clamped = def ? Math.min(def.max, Math.max(def.min, v)) : v;
    updateLayer(`Rig2d param ${id}`, { rig2dParamValues: { ...(layer.rig2dParamValues ?? {}), [id]: clamped } });
  };
  const has = (id: string) => defs.has(id);

  const onPad = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    if (has('angleX')) setParam('angleX', (x - 0.5) * 2 * (defs.get('angleX')?.max ?? 30));
    if (has('angleY')) setParam('angleY', (0.5 - y) * 2 * (defs.get('angleY')?.max ?? 18));
  };

  return (
    <div data-testid="rig2d-layer-inspector" style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
      <span className="m2m-label">RIG 2D — {rig.parts.length} parts · {rig.params.length} params</span>
      {(has('angleX') || has('angleY')) && (
        <div
          role="slider"
          aria-label="Rig head-turn pad"
          tabIndex={0}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); onPad(e); }}
          onPointerMove={(e) => { if (e.buttons) onPad(e); }}
          style={{
            position: 'relative', width: '100%', height: '96px', touchAction: 'none', cursor: 'crosshair',
            border: '1px solid var(--m2m-border-subtle)', borderRadius: 'var(--m2m-radius-sm)', background: 'var(--m2m-bg-inset)',
          }}
        >
          <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: '1px', background: 'var(--m2m-border-subtle)' }} />
          <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: '1px', background: 'var(--m2m-border-subtle)' }} />
          <div
            style={{
              position: 'absolute', width: '12px', height: '12px', borderRadius: '50%', background: 'var(--m2m-accent)',
              left: `calc(${50 + (has('angleX') ? (valueOf('angleX') / (2 * (defs.get('angleX')?.max || 30))) * 100 : 50)}% - 6px)`,
              top: `calc(${50 - (has('angleY') ? (valueOf('angleY') / (2 * (defs.get('angleY')?.max || 18))) * 100 : 50)}% - 6px)`,
            }}
          />
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
        {rig.params.map((param) => (
          <label key={param.id} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <span style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--m2m-font-xs)' }}>
              <span>{param.label ?? param.id}</span>
              <span>{valueOf(param.id).toFixed(2)}</span>
            </span>
            <input
              type="range"
              min={param.min}
              max={param.max}
              step={(param.max - param.min) / 200 || 0.01}
              value={valueOf(param.id)}
              onChange={(e) => setParam(param.id, Number(e.target.value))}
            />
          </label>
        ))}
      </div>
      <button type="button" className="m2m-btn" onClick={() => setStudioOpen(true)}>
        Open Rig2d Studio
      </button>
      {studioOpen && (
        <Rig2dStudio
          layer={layer}
          onClose={() => setStudioOpen(false)}
          onPatchLayer={(summary, patch) => updateLayer(summary, patch)}
        />
      )}
    </div>
  );
}
