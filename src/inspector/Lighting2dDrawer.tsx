import React from 'react';
import {
  light2dGoboSchema,
  sceneLighting2dPassSchema,
  type BeatNode,
  type Light2dGobo,
  type MotionDoc,
  type SceneLighting2dPass,
} from '../types/motionDoc';

/**
 * v0.16.2 (Living 2.5D Phase 3): beat-level cel-lighting drawer. Edits
 * `beat.lighting2d` (max 4 passes) through the same Undoable mutateDoc
 * channel as every other Inspector edit — zero shadow schema. Gobo
 * position edits are numeric here; the Stage overlay previews the result
 * live at compositeZ.
 */

type MutateDoc = (actionName: string, summary: string, updater: (draft: MotionDoc) => MotionDoc, source?: 'user' | 'agent' | 'system') => void;

const GOBO_KINDS: Light2dGobo['kind'][] = ['windowBeam', 'directionalHalfPlane', 'spotCone', 'pathGobo'];
const KEY_BLENDS: Light2dGobo['blendMode'][] = ['screen', 'overlay', 'add', 'normal'];

/* Authored defaults come from the validator itself (single source of
   truth — the drawer's UI chrome stays token-only per check:tokens). */
const AMBIENT_DEFAULT = sceneLighting2dPassSchema.parse({ id: 'schema-default', ambientShadow: {} }).ambientShadow!;
const RIM_DEFAULT = sceneLighting2dPassSchema.parse({ id: 'schema-default', rimLight: { enabled: false } }).rimLight!;
const INNER_DEFAULT = sceneLighting2dPassSchema.parse({ id: 'schema-default', innerOcclusion: { enabled: false } }).innerOcclusion!;

function defaultGobo(id: string): Light2dGobo {
  return light2dGoboSchema.parse({ id, kind: 'windowBeam' });
}

function defaultPass(id: string): SceneLighting2dPass {
  return sceneLighting2dPassSchema.parse({
    id,
    ambientShadow: {},
    keyLights: [defaultGobo('key-1')],
  });
}

export const Lighting2dDrawer: React.FC<{ beat: BeatNode; mutateDoc: MutateDoc }> = ({ beat, mutateDoc }) => {
  const passes = beat.lighting2d ?? [];
  const setPasses = (summary: string, next: SceneLighting2dPass[]) => {
    mutateDoc('lighting2d', summary, (draft) => ({
      ...draft,
      beats: draft.beats.map((b) => (b.id === beat.id ? { ...b, lighting2d: next.length ? next : undefined } : b)),
    }));
  };
  const patchPass = (passId: string, patch: Partial<SceneLighting2dPass>, summary: string) =>
    setPasses(summary, passes.map((p) => (p.id === passId ? { ...p, ...patch } : p)));
  const patchGobo = (passId: string, goboId: string, patch: Partial<Light2dGobo>, summary: string) =>
    setPasses(summary, passes.map((p) => (p.id === passId
      ? { ...p, keyLights: p.keyLights.map((g) => (g.id === goboId ? { ...g, ...patch } : g)) }
      : p)));

  const num = (label: string, value: number, onChange: (v: number) => void, min: number, max: number, step = 0.05) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '84px', flex: '1 1 84px' }}>
      <span className="m2m-label" style={{ marginBottom: 0 }}>{label}</span>
      <input
        className="m2m-input"
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px', maxWidth: '100%' }} data-testid="lighting2d-drawer">
      <span className="m2m-label" style={{ marginBottom: 0 }}>LIGHTING 2D — CEL GOBOS (max 4 passes)</span>
      {passes.length === 0 && <span style={{ opacity: 0.75, fontSize: 'var(--m2m-font-sm)' }}>No lighting passes on this beat — the frame renders unlit.</span>}
      {passes.map((pass) => (
        <div
          key={pass.id}
          style={{ display: 'flex', flexDirection: 'column', gap: '6px', border: '1px solid var(--m2m-border-subtle)', borderRadius: 'var(--m2m-radius-sm)', padding: '8px' }}
        >
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <label className="m2m-check">
              <input type="checkbox" checked={pass.enabled} onChange={(e) => patchPass(pass.id, { enabled: e.target.checked }, `Lighting pass ${pass.id} ${e.target.checked ? 'enabled' : 'disabled'}`)} />
              {pass.id}
            </label>
            <button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => setPasses(`Removed lighting pass ${pass.id}`, passes.filter((p) => p.id !== pass.id))}>
              Remove pass
            </button>
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {num('Composite Z', pass.compositeZ ?? 0, (v) => patchPass(pass.id, { compositeZ: Math.round(v) }, 'Lighting composite Z'), -240, 240, 1)}
            {num('Exclude ink luma', pass.excludeDarkInkLuma, (v) => patchPass(pass.id, { excludeDarkInkLuma: v }, 'Ink exclusion luma'), 0, 0.25, 0.01)}
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: '1 1 140px' }}>
              <span className="m2m-label" style={{ marginBottom: 0 }}>Target layer ids (comma)</span>
              <input className="m2m-input" value={(pass.targetLayerIds ?? []).join(', ')} onChange={(e) => patchPass(pass.id, { targetLayerIds: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }, 'Lighting target layers')} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: '1 1 140px' }}>
              <span className="m2m-label" style={{ marginBottom: 0 }}>Target group ids (comma)</span>
              <input className="m2m-input" value={(pass.targetGroupIds ?? []).join(', ')} onChange={(e) => patchPass(pass.id, { targetGroupIds: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }, 'Lighting target groups')} />
            </label>
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'end' }}>
            <span className="m2m-label" style={{ marginBottom: 0 }}>Ambient</span>
            <input type="color" aria-label="Ambient color" value={pass.ambientShadow?.color ?? AMBIENT_DEFAULT.color} onChange={(e) => patchPass(pass.id, { ambientShadow: { color: e.target.value.toUpperCase(), opacity: pass.ambientShadow?.opacity ?? AMBIENT_DEFAULT.opacity, blendMode: pass.ambientShadow?.blendMode ?? AMBIENT_DEFAULT.blendMode } }, 'Ambient shadow color')} />
            {num('Opacity', pass.ambientShadow?.opacity ?? AMBIENT_DEFAULT.opacity, (v) => patchPass(pass.id, { ambientShadow: { color: pass.ambientShadow?.color ?? AMBIENT_DEFAULT.color, opacity: v, blendMode: pass.ambientShadow?.blendMode ?? AMBIENT_DEFAULT.blendMode } }, 'Ambient opacity'), 0, 1)}
            <select aria-label="Ambient blend" className="m2m-input" value={pass.ambientShadow?.blendMode ?? AMBIENT_DEFAULT.blendMode} onChange={(e) => patchPass(pass.id, { ambientShadow: { color: pass.ambientShadow?.color ?? AMBIENT_DEFAULT.color, opacity: pass.ambientShadow?.opacity ?? AMBIENT_DEFAULT.opacity, blendMode: e.target.value as 'multiply' | 'normal' } }, 'Ambient blend')}>
              <option value="multiply">multiply</option>
              <option value="normal">normal</option>
            </select>
          </div>
          {pass.keyLights.map((gobo) => (
            <div key={gobo.id} style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderLeft: '2px solid var(--m2m-accent)', paddingLeft: '8px' }}>
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="m2m-label" style={{ marginBottom: 0 }}>{gobo.id}</span>
                <select aria-label="Gobo kind" className="m2m-input" value={gobo.kind} onChange={(e) => patchGobo(pass.id, gobo.id, { kind: e.target.value as Light2dGobo['kind'] }, 'Gobo kind')}>
                  {GOBO_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
                <select aria-label="Gobo blend" className="m2m-input" value={gobo.blendMode} onChange={(e) => patchGobo(pass.id, gobo.id, { blendMode: e.target.value as Light2dGobo['blendMode'] }, 'Gobo blend')}>
                  {KEY_BLENDS.map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
                <input type="color" aria-label="Gobo color" value={gobo.color} onChange={(e) => patchGobo(pass.id, gobo.id, { color: e.target.value.toUpperCase() }, 'Gobo color')} />
                <button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => setPasses('Removed key light', passes.map((p) => (p.id === pass.id ? { ...p, keyLights: p.keyLights.filter((g) => g.id !== gobo.id) } : p)))}>Remove</button>
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {num('Angle °', gobo.angleDeg, (v) => patchGobo(pass.id, gobo.id, { angleDeg: v }, 'Gobo angle'), -180, 180, 1)}
                {num('Pos X %', gobo.positionPct[0], (v) => patchGobo(pass.id, gobo.id, { positionPct: [v, gobo.positionPct[1]] }, 'Gobo position X'), -50, 150, 1)}
                {num('Pos Y %', gobo.positionPct[1], (v) => patchGobo(pass.id, gobo.id, { positionPct: [gobo.positionPct[0], v] }, 'Gobo position Y'), -50, 150, 1)}
                {num('Width %', gobo.widthPct, (v) => patchGobo(pass.id, gobo.id, { widthPct: v }, 'Gobo width'), 2, 200, 1)}
                {num('Feather px', gobo.featherPx, (v) => patchGobo(pass.id, gobo.id, { featherPx: v }, 'Gobo feather'), 0, 80, 0.5)}
                {num('Intensity', gobo.intensity, (v) => patchGobo(pass.id, gobo.id, { intensity: v }, 'Gobo intensity'), 0, 2, 0.05)}
                {num('Shadow punch', gobo.shadowPunch, (v) => patchGobo(pass.id, gobo.id, { shadowPunch: v }, 'Shadow punch'), 0, 1, 0.05)}
                {num('Parallax depth', gobo.parallaxDepth, (v) => patchGobo(pass.id, gobo.id, { parallaxDepth: v }, 'Gobo parallax depth'), -2, 2, 0.05)}
              </div>
            </div>
          ))}
          {pass.keyLights.length < 4 && (
            <button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => setPasses('Added key light', passes.map((p) => (p.id === pass.id ? { ...p, keyLights: [...p.keyLights, defaultGobo(`key-${p.keyLights.length + 1}`)] } : p)))}>
              + Add key light
            </button>
          )}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
            <label className="m2m-check">
              <input
                type="checkbox"
                checked={pass.rimLight?.enabled ?? false}
                onChange={(e) => patchPass(pass.id, { rimLight: { enabled: e.target.checked, angleDeg: pass.rimLight?.angleDeg ?? RIM_DEFAULT.angleDeg, widthPx: pass.rimLight?.widthPx ?? RIM_DEFAULT.widthPx, blurPx: pass.rimLight?.blurPx ?? RIM_DEFAULT.blurPx, color: pass.rimLight?.color ?? RIM_DEFAULT.color, opacity: pass.rimLight?.opacity ?? RIM_DEFAULT.opacity, blendMode: pass.rimLight?.blendMode ?? RIM_DEFAULT.blendMode } }, 'Rim light toggle')}
              />
              Rim light
            </label>
            <label className="m2m-check">
              <input
                type="checkbox"
                checked={pass.innerOcclusion?.enabled ?? false}
                onChange={(e) => patchPass(pass.id, { innerOcclusion: { enabled: e.target.checked, radiusPx: pass.innerOcclusion?.radiusPx ?? INNER_DEFAULT.radiusPx, color: pass.innerOcclusion?.color ?? INNER_DEFAULT.color, opacity: pass.innerOcclusion?.opacity ?? INNER_DEFAULT.opacity } }, 'Inner occlusion toggle')}
              />
              Inner occlusion
            </label>
          </div>
        </div>
      ))}
      {passes.length < 4 && (
        <button type="button" className="m2m-btn" onClick={() => setPasses('Added lighting pass', [...passes, defaultPass(`pass-${passes.length + 1}`)])}>
          + Add lighting pass
        </button>
      )}
    </div>
  );
};
