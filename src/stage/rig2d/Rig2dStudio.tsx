import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { StageLayer, VisemeShape } from '../../types/motionDoc';
import { evaluateRig2dParams, evaluateRig2dState } from '../../rig2d/rig2dEval';
import { evaluateWarpDeformer, evaluateRotationDeformer, rig2dPartVisibilityFactor } from '../../rig2d/deformerEval';
import { rig2dParamDefs } from '../../rig2d/rig2dEval';
import { Rig2dStageLayerView } from './Rig2dStageLayerView';

/**
 * v0.16.1 (Living 2.5D Phase 2): Rig2dStudio — interactive posing surface
 * for one rig2d layer. XY head-turn pad drives angleX/angleY overrides at
 * 60fps (physics chains react live through the shared evaluator), param
 * sliders cover every declared param, Blink Test reports the evaluator's
 * real iris visibility factor, Lip-Sync Preview cycles viseme poses, and
 * Save Pose Preset stamps the current pose onto layer.meshRig2d (Undoable
 * patchLayer). FFD cage + pivot overlays render the evaluated deformer
 * grids in viewBox percentage space.
 */

const MOUTH_PREVIEW: Record<VisemeShape, { open: number; form: number }> = {
  closed: { open: 0, form: 0 },
  rest: { open: 0.06, form: 0 },
  wide: { open: 0.4, form: 1 },
  round: { open: 0.7, form: -0.6 },
  open: { open: 1, form: 0.15 },
};
const VISEME_ORDER: VisemeShape[] = ['rest', 'open', 'wide', 'round', 'closed'];

export interface Rig2dStudioProps {
  layer: StageLayer;
  onClose: () => void;
  onPatchLayer: (summary: string, patch: Partial<StageLayer>) => void;
}

export function Rig2dStudio({ layer, onClose, onPatchLayer }: Rig2dStudioProps) {
  const rig = layer.meshRig2d;
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const [ground, setGround] = useState<'dark' | 'light'>('dark');
  const [showCage, setShowCage] = useState(true);
  const [blinkTest, setBlinkTest] = useState(false);
  const [lipSync, setLipSync] = useState(false);
  const [actedTime, setActedTime] = useState(0);
  const [presetName, setPresetName] = useState('');
  const rafRef = useRef<number>(0);
  const startRef = useRef<number>(0);

  useEffect(() => {
    startRef.current = performance.now();
    const tick = (now: number) => {
      setActedTime((now - startRef.current) / 1000);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, []);

  const defs = useMemo(() => (rig ? rig2dParamDefs(rig) : new Map()), [rig]);
  const has = (id: string) => defs.has(id);

  const effectiveOverrides = useMemo(() => {
    const next = { ...overrides };
    if (blinkTest && (has('eyeBlinkL') || has('eyeBlinkR'))) {
      const phase = actedTime % 1.6;
      const v = phase < 0.18 ? 1 : 0;
      if (has('eyeBlinkL')) next.eyeBlinkL = v;
      if (has('eyeBlinkR')) next.eyeBlinkR = v;
    }
    if (lipSync && (has('mouthOpen') || has('mouthForm'))) {
      const idx = Math.floor(actedTime / 0.4) % VISEME_ORDER.length;
      const shape = MOUTH_PREVIEW[VISEME_ORDER[idx]];
      if (has('mouthOpen')) next.mouthOpen = shape.open;
      if (has('mouthForm')) next.mouthForm = shape.form;
    }
    return next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overrides, blinkTest, lipSync, actedTime, rig]);

  const state = useMemo(
    () => evaluateRig2dState(layer, 0, { paramOverrides: effectiveOverrides }),
    [layer, effectiveOverrides],
  );

  const irisVisibility = useMemo(() => {
    if (!rig) return 1;
    const reader = (id: string) => state.params.get(id) ?? defs.get(id)?.defaultValue ?? 0;
    const iris = rig.parts.find((p) => /iris|pupil/i.test(p.id));
    if (!iris?.visibilityRanges?.length) return -1;
    return rig2dPartVisibilityFactor(iris.visibilityRanges, reader);
  }, [rig, state, defs]);

  if (!rig) return null;
  const [vw, vh] = rig.viewBox;
  const clampParam = (id: string, v: number) => {
    const def = defs.get(id);
    return def ? Math.min(def.max, Math.max(def.min, v)) : v;
  };
  const setParam = (id: string, v: number) => setOverrides((prev) => ({ ...prev, [id]: clampParam(id, v) }));
  const authoredValue = (id: string) => layer.rig2dParamValues?.[id] ?? defs.get(id)?.defaultValue ?? 0;
  const displayValue = (id: string) => effectiveOverrides[id] ?? authoredValue(id);

  const onPadPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    if (has('angleX')) setParam('angleX', (x - 0.5) * 2 * (defs.get('angleX')?.max ?? 30));
    if (has('angleY')) setParam('angleY', (0.5 - y) * 2 * (defs.get('angleY')?.max ?? 18));
  };

  const savePreset = () => {
    const id = presetName.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '');
    if (!id || !rig) return;
    const params = evaluateRig2dParams(layer, 0, 0);
    for (const [k, v] of Object.entries(effectiveOverrides)) params.set(k, v);
    const values: Record<string, number> = {};
    for (const [k, v] of params) values[k] = Math.round(v * 1000) / 1000;
    const existing = (rig.posePresets ?? []).filter((p) => p.id !== id);
    onPatchLayer(`Saved rig2d pose preset ${id}`, {
      meshRig2d: { ...rig, posePresets: [...existing, { id, label: presetName.trim(), values }] },
    });
    setPresetName('');
  };

  const reader = (id: string) => state.params.get(id) ?? defs.get(id)?.defaultValue ?? 0;
  const warpCages = (rig.warpDeformers ?? []).map((def) => {
    const ev = evaluateWarpDeformer(def, reader, defs);
    return { def, grid: ev.grid, cols: def.cols, rows: def.rows };
  });
  const rotPivots = (rig.rotationDeformers ?? []).map((def) => {
    const ev = evaluateRotationDeformer(def, reader, defs);
    return { def, ev };
  });

  return (
    <div
      role="dialog"
      aria-label="Rig2d Studio"
      style={{
        position: 'fixed', inset: 0, zIndex: 90, display: 'flex', flexDirection: 'column',
        background: 'var(--m2m-bg-panel)',
      }}
    >
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', padding: '8px 12px', borderBottom: '1px solid var(--m2m-border-subtle)', flexWrap: 'wrap' }}>
        <span className="m2m-label" style={{ marginBottom: 0 }}>RIG2D STUDIO — {layer.id}</span>
        <button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => setGround(ground === 'dark' ? 'light' : 'dark')}>
          Ground: {ground}
        </button>
        <button type="button" className="m2m-btn m2m-btn-ghost" aria-pressed={showCage} onClick={() => setShowCage(!showCage)}>
          FFD cage {showCage ? 'on' : 'off'}
        </button>
        <button type="button" className="m2m-btn m2m-btn-ghost" aria-pressed={blinkTest} onClick={() => setBlinkTest(!blinkTest)}>
          Blink Test
        </button>
        <button type="button" className="m2m-btn m2m-btn-ghost" aria-pressed={lipSync} onClick={() => setLipSync(!lipSync)}>
          Lip-Sync Preview
        </button>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: '6px', alignItems: 'center' }}>
          <input className="m2m-input" placeholder="Preset name" value={presetName} onChange={(e) => setPresetName(e.target.value)} style={{ width: '140px' }} />
          <button type="button" className="m2m-btn" onClick={savePreset} disabled={!presetName.trim()}>Save Pose Preset</button>
          <button type="button" className="m2m-btn m2m-btn-ghost" onClick={onClose}>Close</button>
        </span>
      </div>
      <div style={{ display: 'flex', gap: '12px', flex: 1, minHeight: 0, flexWrap: 'wrap', padding: '12px' }}>
        <div
          style={{
            position: 'relative', flex: '1 1 360px', minHeight: '320px',
            background: ground === 'dark' ? 'var(--m2m-bg-inset)' : 'var(--m2m-bg-elevated)',
            border: '1px solid var(--m2m-border-subtle)', borderRadius: 'var(--m2m-radius-md)', overflow: 'hidden',
          }}
        >
          <Rig2dStageLayerView layer={layer} timeSec={0} paramOverrides={effectiveOverrides} fillParent />
          {showCage && (
            <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} viewBox={`0 0 ${vw} ${vh}`} preserveAspectRatio="none">
              {warpCages.map(({ def, grid, cols, rows }) => (
                <g key={def.id} stroke="var(--m2m-accent)" strokeWidth={Math.max(0.4, vw / 300)} fill="none">
                  {Array.from({ length: rows }, (_, r) => (
                    <polyline key={`r${r}`} points={Array.from({ length: cols }, (_, c) => `${grid[(r * cols + c) * 2]},${grid[(r * cols + c) * 2 + 1]}`).join(' ')} />
                  ))}
                  {Array.from({ length: cols }, (_, c) => (
                    <polyline key={`c${c}`} points={Array.from({ length: rows }, (_, r) => `${grid[(r * cols + c) * 2]},${grid[(r * cols + c) * 2 + 1]}`).join(' ')} />
                  ))}
                  {Array.from({ length: cols * rows }, (_, i) => (
                    <circle key={`p${i}`} cx={grid[i * 2]} cy={grid[i * 2 + 1]} r={Math.max(0.8, vw / 120)} fill="var(--m2m-accent)" stroke="none" />
                  ))}
                </g>
              ))}
              {rotPivots.map(({ def }) => (
                <g key={def.id}>
                  <circle cx={def.pivot[0]} cy={def.pivot[1]} r={Math.max(1, vw / 90)} fill="none" stroke="var(--m2m-accent)" strokeWidth={Math.max(0.4, vw / 300)} />
                  <line x1={def.pivot[0] - vw / 60} y1={def.pivot[1]} x2={def.pivot[0] + vw / 60} y2={def.pivot[1]} stroke="var(--m2m-accent)" strokeWidth={Math.max(0.4, vw / 300)} />
                  <line x1={def.pivot[0]} y1={def.pivot[1] - vh / 60} x2={def.pivot[0]} y2={def.pivot[1] + vh / 60} stroke="var(--m2m-accent)" strokeWidth={Math.max(0.4, vw / 300)} />
                </g>
              ))}
            </svg>
          )}
          {blinkTest && (
            <div style={{ position: 'absolute', left: '8px', bottom: '8px', background: 'var(--m2m-bg-panel)', border: '1px solid var(--m2m-border-subtle)', borderRadius: 'var(--m2m-radius-sm)', padding: '4px 8px', fontSize: 'var(--m2m-font-sm)' }}>
              {irisVisibility < 0 ? 'Blink Test: no gated iris part found.' : `Iris visibility factor: ${irisVisibility.toFixed(2)}${irisVisibility === 0 ? ' — cel fully swapped, zero iris leak.' : ''}`}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '280px', maxWidth: '100%', overflowY: 'auto' }}>
          {(has('angleX') || has('angleY')) && (
            <div>
              <span className="m2m-label">HEAD-TURN XY PAD</span>
              <div
                role="slider"
                aria-label="Head turn pad"
                tabIndex={0}
                onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); onPadPointer(e); }}
                onPointerMove={(e) => { if (e.buttons) onPadPointer(e); }}
                style={{
                  position: 'relative', width: '100%', height: '160px', touchAction: 'none', cursor: 'crosshair',
                  border: '1px solid var(--m2m-border-subtle)', borderRadius: 'var(--m2m-radius-sm)', background: 'var(--m2m-bg-inset)',
                }}
              >
                <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: '1px', background: 'var(--m2m-border-subtle)' }} />
                <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: '1px', background: 'var(--m2m-border-subtle)' }} />
                <div
                  style={{
                    position: 'absolute', width: '14px', height: '14px', borderRadius: '50%', background: 'var(--m2m-accent)',
                    left: `calc(${50 + (has('angleX') ? (displayValue('angleX') / (2 * (defs.get('angleX')?.max || 30))) * 100 : 50)}% - 7px)`,
                    top: `calc(${50 - (has('angleY') ? (displayValue('angleY') / (2 * (defs.get('angleY')?.max || 18))) * 100 : 50)}% - 7px)`,
                  }}
                />
              </div>
              <div style={{ fontSize: 'var(--m2m-font-xs)', opacity: 0.8 }}>
                angleX {displayValue('angleX').toFixed(1)} · angleY {displayValue('angleY').toFixed(1)} — physics hair/earring sway reacts live.
              </div>
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <span className="m2m-label">PARAMETERS</span>
            {rig.params.map((param) => (
              <label key={param.id} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <span style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--m2m-font-xs)' }}>
                  <span>{param.label ?? param.id}</span>
                  <span>{displayValue(param.id).toFixed(2)}</span>
                </span>
                <input
                  type="range"
                  min={param.min}
                  max={param.max}
                  step={(param.max - param.min) / 200 || 0.01}
                  value={displayValue(param.id)}
                  onChange={(e) => setParam(param.id, Number(e.target.value))}
                />
              </label>
            ))}
            <button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => setOverrides({})}>Reset overrides</button>
          </div>
          {(rig.posePresets?.length ?? 0) > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span className="m2m-label">POSE PRESETS</span>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {(rig.posePresets ?? []).map((preset) => (
                  <button key={preset.id} type="button" className="m2m-btn m2m-btn-ghost" onClick={() => setOverrides({ ...preset.values })}>{preset.label ?? preset.id}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
