import React, { useMemo, useState } from 'react';
import {
  beatNodeSchema,
  motionDocSchema,
  stageLayerSchema,
  type BeatNode,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';

/**
 * v0.12.12 Part 3 (Tier 1 + Tier 2) — Advanced Engine accordions.
 *
 * Every tab (Style / Camera / Props / Beats & Layers) gains:
 *  - a live override-pill row showing which document/beat engine systems are
 *    active (renderMode, dimensionProfile, backgroundOverride, camera moves,
 *    camera2dPath, cursorFollowZoom, floorMode/postFx, globals, definitions);
 *  - schema-driven field editors (paths declared in `ADVANCED_FIELDS` and
 *    validated against the real Zod schemas by the parity test — never
 *    hard-coded to one document shape);
 *  - the camera2dPath editor (2..8 authored stops);
 *  - the scoped Raw JSON Inspector (Document / Beat / Layer) validated through
 *    the same canonical Zod schemas, applied through `mutateDoc` so Undo,
 *    Redo and Revert keep working exactly like every other edit.
 *
 * Mobile-safe: every row wraps at <=520px (see `.m2m-adv-*` rules in
 * shell.css) — no fixed widths above the viewport.
 */

export type AdvancedTab = 'properties' | 'look' | 'camera' | 'format';

export interface AdvancedFieldSpec {
  scope: 'doc' | 'beat' | 'layer';
  /** Property path inside the scoped object. */
  path: string[];
  label: string;
  type: 'select' | 'number' | 'checkbox' | 'text';
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
  /** Optional gating: only show when this predicate over the scope passes. */
  showIf?: (scopeValue: Record<string, unknown>) => boolean;
}

/** Complete layer-easing enum (validated against layerEasingSchema in tests). */
const EASING_OPTIONS = [
  'auto', 'expoOut', 'expoInOut', 'quintOut', 'quintInOut', 'linear',
  'easeIn', 'easeOut', 'easeInOut', 'springGentle', 'springBouncy', 'overshootSnap', 'elasticBounce', 'step', 'stepEnd',
];

/**
 * Declarative, schema-driven field lists per tab. Paths are walked by
 * `getPath`/`setPath`; the parity test patches a fixture document at each
 * path and re-parses it through the canonical schema, so a stale path or
 * out-of-enum option fails CI instead of silently editing nothing.
 */
export const ADVANCED_FIELDS: Record<'look' | 'camera' | 'props', AdvancedFieldSpec[]> = {
  look: [
    { scope: 'doc', path: ['renderMode'], label: 'Render mode', type: 'select', options: ['2dMinimal', '2.5dSpatial', '3dTactileClay', 'hybridCinema'] },
    { scope: 'doc', path: ['dimensionProfile'], label: 'Dimension profile', type: 'select', options: ['2d', '2d+3d', '3d'] },
    { scope: 'doc', path: ['background', 'family'], label: 'Background family', type: 'select', options: ['solid', 'grid', 'materialStock', 'shader', 'threeWorld', 'morphIllustration', 'photo'] },
    { scope: 'doc', path: ['background', 'floorMode'], label: 'Floor mode', type: 'select', options: ['auto', 'none', 'shadowCatcher', 'reflectiveStudio'] },
    { scope: 'doc', path: ['background', 'envPreset'], label: 'Environment preset', type: 'select', options: ['studioSoftbox', 'highContrastChrome', 'warmEditorial', 'darkNeon'] },
    { scope: 'doc', path: ['background', 'lightingRig'], label: 'Lighting rig', type: 'select', options: ['softboxCyclorama', 'macroKeyLight', 'neonEdge', 'flatCatalog'] },
    { scope: 'doc', path: ['background', 'postFx', 'ssao'], label: 'Post FX · SSAO', type: 'number', min: 0, max: 1, step: 0.05 },
    { scope: 'doc', path: ['background', 'postFx', 'bloom'], label: 'Post FX · Bloom', type: 'number', min: 0, max: 1, step: 0.05 },
    { scope: 'doc', path: ['foregroundSplitZ'], label: 'Foreground split Z', type: 'number', min: -240, max: 240, step: 1 },
    { scope: 'doc', path: ['motionBlur', 'enabled'], label: 'Motion blur', type: 'checkbox' },
    { scope: 'doc', path: ['motionBlur', 'shutterAngleDeg'], label: 'Shutter angle', type: 'number', min: 0, max: 360, step: 5, showIf: (d) => Boolean((d.motionBlur as { enabled?: boolean } | undefined)?.enabled) },
    { scope: 'doc', path: ['motionSignature', 'easing'], label: 'Signature easing', type: 'select', options: EASING_OPTIONS },
    { scope: 'doc', path: ['motionSignature', 'staggerSec'], label: 'Signature stagger (s)', type: 'number', min: 0, max: 1.5, step: 0.01 },
  ],
  camera: [
    { scope: 'beat', path: ['camera', 'move'], label: 'Camera move', type: 'select', options: ['static', 'pushIn', 'pullOut', 'panLeft', 'panRight', 'tiltUp', 'tiltDown', 'orbitLeft', 'orbitRight', 'handheld', 'dollyZoom'] },
    { scope: 'beat', path: ['camera', 'moveAmount'], label: 'Move amount', type: 'number', min: 0, max: 1, step: 0.05 },
    { scope: 'beat', path: ['camera', 'focalLengthMm'], label: 'Focal length (mm)', type: 'number', min: 16, max: 200, step: 1 },
    { scope: 'beat', path: ['camera', 'zoom'], label: 'Lens zoom', type: 'number', min: 0.5, max: 3, step: 0.01 },
    { scope: 'beat', path: ['camera', 'pitchX'], label: 'Pitch X (deg)', type: 'number', min: -45, max: 45, step: 0.5 },
    { scope: 'beat', path: ['camera', 'yawY'], label: 'Yaw Y (deg)', type: 'number', min: -60, max: 60, step: 0.5 },
    { scope: 'beat', path: ['camera', 'rollZ'], label: 'Roll Z (deg)', type: 'number', min: -30, max: 30, step: 0.5 },
    { scope: 'beat', path: ['camera', 'cursorFollowZoom', 'enabled'], label: 'Cursor-follow zoom', type: 'checkbox' },
    { scope: 'beat', path: ['camera', 'cursorFollowZoom', 'amount'], label: 'Cursor zoom amount', type: 'number', min: 0, max: 0.6, step: 0.01, showIf: (b) => Boolean((b.camera as { cursorFollowZoom?: { enabled?: boolean } } | undefined)?.cursorFollowZoom?.enabled) },
    { scope: 'beat', path: ['backgroundOverride', 'enabled'], label: 'Beat background override', type: 'checkbox' },
    { scope: 'beat', path: ['backgroundOverride', 'family'], label: 'Override family', type: 'select', options: ['solid', 'grid', 'materialStock', 'shader', 'threeWorld', 'morphIllustration', 'photo'], showIf: (b) => Boolean((b.backgroundOverride as { enabled?: boolean } | undefined)?.enabled) },
  ],
  props: [
    { scope: 'layer', path: ['blendMode'], label: 'Blend mode', type: 'select', options: ['normal', 'multiply', 'screen', 'overlay', 'add'] },
    { scope: 'layer', path: ['loopMotion'], label: 'Loop motion', type: 'select', options: ['none', 'floatIdle', 'pulseBreath', 'pendulumSway', 'marqueeLeft', 'marqueeRight'] },
    { scope: 'layer', path: ['blurPx'], label: 'Blur (px)', type: 'number', min: 0, max: 60, step: 0.5 },
    { scope: 'layer', path: ['opacity'], label: 'Opacity', type: 'number', min: 0, max: 1, step: 0.05 },
    { scope: 'layer', path: ['heightScale'], label: 'Height scale', type: 'number', min: 0.1, max: 3, step: 0.05 },
  ],
};

/* ------------------------------------------------------------------ */
/* Path helpers (pure — unit-tested directly)                          */
/* ------------------------------------------------------------------ */

export function getPath(target: unknown, path: readonly string[]): unknown {
  let cursor: unknown = target;
  for (const key of path) {
    if (cursor === null || cursor === undefined || typeof cursor !== 'object') return undefined;
    cursor = (cursor as Record<string, unknown>)[key];
  }
  return cursor;
}

/** Immutably sets a nested path; intermediate objects are created on demand. */
export function setPath<T>(target: T, path: readonly string[], value: unknown): T {
  if (path.length === 0) return value as T;
  const [head, ...rest] = path;
  const base = (target && typeof target === 'object' && !Array.isArray(target) ? target : {}) as Record<string, unknown>;
  const current = base[head];
  return {
    ...base,
    [head]: rest.length === 0 ? value : setPath(current && typeof current === 'object' ? current : {}, rest, value),
  } as T;
}

/* ------------------------------------------------------------------ */
/* Override pills                                                      */
/* ------------------------------------------------------------------ */

export function collectOverridePills(doc: MotionDoc, beat?: BeatNode | null): string[] {
  const pills: string[] = [doc.renderMode];
  if (doc.dimensionProfile) pills.push(`profile ${doc.dimensionProfile}`);
  if (doc.background.floorMode && doc.background.floorMode !== 'auto') pills.push(`floor ${doc.background.floorMode}`);
  if (doc.background.postFx && (doc.background.postFx.ssao > 0 || doc.background.postFx.bloom > 0)) pills.push('postFx on');
  if (doc.background.splatBackground) pills.push('splat cloud');
  if (doc.foregroundSplitZ !== undefined) pills.push(`splitZ ${doc.foregroundSplitZ}`);
  if (beat?.backgroundOverride?.enabled) pills.push(`bgOverride ${beat.backgroundOverride.family}`);
  if (beat) {
    if (beat.camera.move !== 'static') pills.push(beat.camera.move);
    if ((beat.camera.camera2dPath?.length ?? 0) >= 2) pills.push(`2dPath ${beat.camera.camera2dPath!.length}`);
    if (beat.camera.cursorFollowZoom?.enabled) pills.push('cursorZoom');
  }
  const globals = doc.globalLayers?.length ?? 0;
  if (globals > 0) pills.push(`globals ${globals}`);
  const defs = (doc.componentDefinitions?.length ?? 0) + (doc.thingDefinitions?.length ?? 0) + (doc.rigDefinitions?.length ?? 0);
  if (defs > 0) pills.push(`defs ${defs}`);
  return pills;
}

export const OverridePills: React.FC<{ doc: MotionDoc; beat?: BeatNode | null }> = ({ doc, beat }) => {
  const pills = useMemo(() => collectOverridePills(doc, beat), [doc, beat]);
  return (
    <div className="m2m-adv-pills" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '8px' }}>
      {pills.map((pill) => (
        <span key={pill} className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
          {pill}
        </span>
      ))}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Accordion wrapper                                                   */
/* ------------------------------------------------------------------ */

export const AdvancedAccordion: React.FC<{ title: string; defaultOpen?: boolean; children: React.ReactNode }> = ({
  title,
  defaultOpen = false,
  children,
}) => (
  <details className="m2m-adv-accordion" open={defaultOpen} style={{ border: '1px solid var(--m2m-border-subtle)', borderRadius: '8px', padding: '0 8px 8px', marginBottom: '8px', maxWidth: '100%' }}>
    <summary style={{ cursor: 'pointer', fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', padding: '8px 0', color: 'var(--m2m-text-secondary, inherit)' }}>
      {title}
    </summary>
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>{children}</div>
  </details>
);

/* ------------------------------------------------------------------ */
/* Generic schema-driven field row                                     */
/* ------------------------------------------------------------------ */

export const AdvancedFieldRow: React.FC<{
  spec: AdvancedFieldSpec;
  value: unknown;
  onChange: (value: unknown) => void;
}> = ({ spec, value, onChange }) => {
  const id = `adv-${spec.scope}-${spec.path.join('-')}`;
  return (
    <div className="m2m-adv-row" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', maxWidth: '100%' }}>
      <label htmlFor={id} style={{ flex: '1 1 140px', minWidth: '120px', fontSize: '11px', color: 'var(--m2m-text-secondary, inherit)' }}>
        {spec.label}
      </label>
      {spec.type === 'checkbox' ? (
        <input id={id} type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
      ) : spec.type === 'select' ? (
        <select id={id} className="m2m-select" style={{ flex: '1 1 150px', minWidth: '110px', maxWidth: '240px' }} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
          {(spec.options ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : spec.type === 'number' ? (
        <input
          id={id}
          type="number"
          className="m2m-input"
          style={{ flex: '1 1 110px', minWidth: '90px', maxWidth: '160px' }}
          value={typeof value === 'number' && Number.isFinite(value) ? value : ''}
          min={spec.min}
          max={spec.max}
          step={spec.step ?? 'any'}
          onChange={(e) => {
            const next = e.target.value === '' ? undefined : Number(e.target.value);
            if (next === undefined || Number.isFinite(next)) onChange(next);
          }}
        />
      ) : (
        <input id={id} type="text" className="m2m-input" style={{ flex: '1 1 160px', minWidth: '110px', maxWidth: '280px' }} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* camera2dPath editor (2..8 stops)                                    */
/* ------------------------------------------------------------------ */

interface Camera2dStop {
  atPct: number;
  zoom: number;
  panXPct: number;
  panYPct: number;
  rotYDeg: number;
  easing: string;
}

export const defaultCamera2dStop = (atPct: number): Camera2dStop => ({
  atPct,
  zoom: 1,
  panXPct: 0,
  panYPct: 0,
  rotYDeg: 0,
  easing: 'easeInOut',
});

export const CameraPathEditor: React.FC<{
  stops: Camera2dStop[] | undefined;
  onChange: (stops: Camera2dStop[] | undefined) => void;
}> = ({ stops, onChange }) => {
  const list = stops ?? [];
  const update = (index: number, patch: Partial<Camera2dStop>) => {
    const next = list.map((stop, i) => (i === index ? { ...stop, ...patch } : stop));
    onChange(next);
  };
  return (
    <div className="m2m-adv-camerapath" style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxWidth: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <span className="m2m-label" style={{ marginBottom: 0 }}>
          CAMERA 2D PATH ({list.length}/8 stops)
        </span>
        <span style={{ display: 'flex', gap: '4px' }}>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            disabled={list.length >= 8}
            onClick={() => {
              const atPct = list.length === 0 ? 0 : Math.min(1, Math.round((list.length / (list.length + 1)) * 100) / 100);
              onChange([...list, defaultCamera2dStop(atPct)]);
            }}
          >
            + Stop
          </button>
          <button type="button" className="m2m-btn m2m-btn-ghost" disabled={list.length === 0} onClick={() => onChange(undefined)}>
            Clear
          </button>
        </span>
      </div>
      {list.map((stop, index) => (
        <div key={`${index}-${stop.atPct}`} className="m2m-adv-stop" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', border: '1px dashed var(--m2m-border-subtle)', borderRadius: '6px', padding: '6px', maxWidth: '100%' }}>
          <span className="m2m-mono" style={{ fontSize: '10px', minWidth: '44px' }}>
            #{index + 1}
          </span>
          <label style={{ fontSize: '10px' }}>
            at
            <input type="number" min={0} max={1} step={0.05} value={stop.atPct} onChange={(e) => update(index, { atPct: Math.max(0, Math.min(1, Number(e.target.value))) })} style={{ width: '64px', marginLeft: '4px' }} />
          </label>
          <label style={{ fontSize: '10px' }}>
            zoom
            <input type="number" min={0.6} max={3.2} step={0.05} value={stop.zoom} onChange={(e) => update(index, { zoom: Number(e.target.value) })} style={{ width: '64px', marginLeft: '4px' }} />
          </label>
          <label style={{ fontSize: '10px' }}>
            panX
            <input type="number" min={-60} max={60} step={1} value={stop.panXPct} onChange={(e) => update(index, { panXPct: Number(e.target.value) })} style={{ width: '64px', marginLeft: '4px' }} />
          </label>
          <label style={{ fontSize: '10px' }}>
            panY
            <input type="number" min={-60} max={60} step={1} value={stop.panYPct} onChange={(e) => update(index, { panYPct: Number(e.target.value) })} style={{ width: '64px', marginLeft: '4px' }} />
          </label>
          <label style={{ fontSize: '10px' }}>
            rotY
            <input type="number" min={-24} max={24} step={0.5} value={stop.rotYDeg} onChange={(e) => update(index, { rotYDeg: Number(e.target.value) })} style={{ width: '64px', marginLeft: '4px' }} />
          </label>
          <select className="m2m-select" value={stop.easing} onChange={(e) => update(index, { easing: e.target.value })} style={{ maxWidth: '150px' }}>
            {EASING_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            onClick={() => onChange(list.filter((_, i) => i !== index))}
            aria-label={`Remove camera stop ${index + 1}`}
          >
            ✕
          </button>
        </div>
      ))}
      {list.length === 0 && (
        <span style={{ fontSize: '10px', opacity: 0.7 }}>No authored path — move/static presets drive the camera.</span>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Scoped Raw JSON Inspector (Tier 2)                                  */
/* ------------------------------------------------------------------ */

export type RawJsonScope = 'document' | 'beat' | 'layer';

export interface RawJsonValidation {
  ok: boolean;
  value?: MotionDoc | BeatNode | StageLayer;
  error?: string;
}

/**
 * Validates scoped JSON text through the SAME canonical Zod schemas the app
 * uses (motionDocSchema / beatNodeSchema / stageLayerSchema) — never a
 * hand-rolled validator.
 */
export function validateScopedJson(scope: RawJsonScope, text: string): RawJsonValidation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Scoped JSON must be an object.' };
  }
  if (scope === 'document') {
    const result = motionDocSchema.safeParse(parsed);
    return result.success ? { ok: true, value: result.data } : { ok: false, error: zodIssueSummary(result.error.issues) };
  }
  if (scope === 'beat') {
    const result = beatNodeSchema.safeParse(parsed);
    return result.success ? { ok: true, value: result.data } : { ok: false, error: zodIssueSummary(result.error.issues) };
  }
  const result = stageLayerSchema.safeParse(parsed);
  return result.success ? { ok: true, value: result.data } : { ok: false, error: zodIssueSummary(result.error.issues) };
}

function zodIssueSummary(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): string {
  return issues
    .slice(0, 4)
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
}

export const RawJsonInspector: React.FC<{
  scope: RawJsonScope;
  scopedValue: unknown;
  onApply: (value: unknown) => void;
}> = ({ scope, scopedValue, onApply }) => {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; message: string } | null>(null);

  const syncFromDoc = () => {
    setText(JSON.stringify(scopedValue ?? null, null, 2));
    setStatus(null);
  };
  const apply = () => {
    const validation = validateScopedJson(scope, text);
    if (!validation.ok) {
      setStatus({ tone: 'error', message: validation.error ?? 'Validation failed.' });
      return;
    }
    onApply(validation.value);
    setStatus({ tone: 'ok', message: `Applied valid ${scope} JSON (undoable).` });
  };
  return (
    <div className="m2m-adv-rawjson" style={{ maxWidth: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => { setOpen((v) => !v); if (!open) syncFromDoc(); }}>
          {open ? 'Close Raw JSON Inspector' : `Inspect / Edit ${scope} JSON`}
        </button>
        {open && (
          <button type="button" className="m2m-btn m2m-btn-ghost" onClick={syncFromDoc}>
            Revert
          </button>
        )}
      </div>
      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' }}>
          <textarea
            aria-label={`Raw ${scope} JSON`}
            className="m2m-mono"
            spellCheck={false}
            value={text}
            onChange={(e) => { setText(e.target.value); setStatus(null); }}
            style={{ width: '100%', maxWidth: '100%', minHeight: '180px', resize: 'vertical', fontSize: '11px', borderRadius: '6px', border: '1px solid var(--m2m-border-subtle)', background: 'var(--m2m-surface, transparent)', color: 'inherit', padding: '8px', boxSizing: 'border-box' }}
          />
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              onClick={() => {
                const validation = validateScopedJson(scope, text);
                setStatus(validation.ok ? { tone: 'ok', message: `Valid ${scope} JSON.` } : { tone: 'error', message: validation.error ?? 'Invalid.' });
              }}
            >
              Validate
            </button>
            <button type="button" className="m2m-btn" onClick={apply}>
              Apply (Undoable)
            </button>
          </div>
          {status && (
            <span role="status" style={{ fontSize: '10px', color: status.tone === 'ok' ? 'var(--m2m-success-text)' : 'var(--m2m-danger-text)' }}>
              {status.message}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Section                                                             */
/* ------------------------------------------------------------------ */

export const AdvancedEngineSection: React.FC<{
  tab: AdvancedTab;
  doc: MotionDoc;
  beat: BeatNode | null;
  layer: StageLayer | null;
  mutateDoc: (actionName: string, summary: string, updater: (draft: MotionDoc) => MotionDoc, source?: 'user' | 'agent' | 'system') => void;
}> = ({ tab, doc, beat, layer, mutateDoc }) => {
  const scopeValue = (scope: AdvancedFieldSpec['scope']): Record<string, unknown> =>
    (scope === 'doc' ? doc : scope === 'beat' ? beat : layer) as unknown as Record<string, unknown>;

  const applyField = (spec: AdvancedFieldSpec, value: unknown) => {
    mutateDoc('advanced_engine', `Advanced ${spec.label}`, (draft) => {
      if (spec.scope === 'doc') return setPath(draft, spec.path, value);
      if (spec.scope === 'beat') {
        if (!beat) return draft;
        return { ...draft, beats: draft.beats.map((b) => (b.id === beat.id ? (setPath(b, spec.path, value) as BeatNode) : b)) };
      }
      if (!layer || !beat) return draft;
      return {
        ...draft,
        beats: draft.beats.map((b) =>
          b.id === beat.id ? { ...b, layers: b.layers.map((l) => (l.id === layer.id ? (setPath(l, spec.path, value) as StageLayer) : l)) } : b
        ),
      };
    });
  };

  const applyRaw = (scope: RawJsonScope, value: unknown) => {
    mutateDoc('raw_json_inspect', `Applied raw ${scope} JSON`, (draft) => {
      if (scope === 'document') return value as MotionDoc;
      if (scope === 'beat') {
        const next = value as BeatNode;
        return { ...draft, beats: draft.beats.map((b) => (b.id === next.id ? next : b)) };
      }
      const next = value as StageLayer;
      return {
        ...draft,
        beats: draft.beats.map((b) =>
          b.id === beat?.id ? { ...b, layers: b.layers.map((l) => (l.id === next.id ? next : l)) } : b
        ),
      };
    });
  };

  const fields = tab === 'properties' ? ADVANCED_FIELDS.props : tab === 'look' || tab === 'camera' ? ADVANCED_FIELDS[tab] : [];
  const visibleFields = fields.filter((spec) => !spec.showIf || spec.showIf(scopeValue(spec.scope)));

  return (
    <div className="m2m-adv-engine" style={{ maxWidth: '100%' }}>
      <AdvancedAccordion title="ADVANCED ENGINE — OVERRIDES" defaultOpen={false}>
        <OverridePills doc={doc} beat={beat} />
        {visibleFields.map((spec) => (
          <AdvancedFieldRow key={`${spec.scope}-${spec.path.join('.')}`} spec={spec} value={getPath(scopeValue(spec.scope), spec.path)} onChange={(value) => applyField(spec, value)} />
        ))}
        {tab === 'camera' && (
          <CameraPathEditor
            stops={beat?.camera.camera2dPath}
            onChange={(stops) => {
              if (!beat) return;
              mutateDoc('advanced_engine', stops ? `Camera 2D path with ${stops.length} stops` : 'Cleared camera 2D path', (draft) => ({
                ...draft,
                beats: draft.beats.map((b) =>
                  b.id === beat.id
                    ? { ...b, camera: { ...b.camera, camera2dPath: stops && stops.length >= 2 ? (stops as BeatNode['camera']['camera2dPath']) : undefined } }
                    : b
                ),
              }));
            }}
          />
        )}
        {(tab === 'properties' || tab === 'camera' || tab === 'look') && (
          <div className="m2m-adv-rawjson-block" style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
            <RawJsonInspector scope="document" scopedValue={doc} onApply={(value) => applyRaw('document', value)} />
            {beat && <RawJsonInspector scope="beat" scopedValue={beat} onApply={(value) => applyRaw('beat', value)} />}
            {layer && <RawJsonInspector scope="layer" scopedValue={layer} onApply={(value) => applyRaw('layer', value)} />}
          </div>
        )}
      </AdvancedAccordion>

      {tab === 'properties' && !layer && (
        <AdvancedAccordion title="BEATS & LAYERS — GLOBALS / DEFINITIONS">
          <div style={{ fontSize: '11px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span className="m2m-label" style={{ marginBottom: 0 }}>
              GLOBAL LAYERS ({doc.globalLayers?.length ?? 0})
            </span>
            {(doc.globalLayers ?? []).map((globalLayer) => (
              <span key={globalLayer.id} className="m2m-mono" style={{ fontSize: '10px' }}>
                {globalLayer.id} · {globalLayer.kind} · {globalLayer.placement ?? 'frame'}
              </span>
            ))}
            {(doc.globalLayers?.length ?? 0) === 0 && <span style={{ opacity: 0.7 }}>No global layers.</span>}
            <span className="m2m-label" style={{ margin: '6px 0 0' }}>
              DEFINITIONS
            </span>
            <span className="m2m-mono" style={{ fontSize: '10px' }}>
              components {doc.componentDefinitions?.length ?? 0} · things {doc.thingDefinitions?.length ?? 0} · rigs {doc.rigDefinitions?.length ?? 0}
            </span>
          </div>
        </AdvancedAccordion>
      )}
    </div>
  );
};

export default AdvancedEngineSection;
