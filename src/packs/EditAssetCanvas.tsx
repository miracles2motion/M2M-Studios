/**
 * Pack v1 Phase 2 PR 1 (v0.14.24) — the visual **Edit Asset Canvas**:
 * clicking an asset in Marketplace → Packs (or "Edit Asset in Pack" from a
 * layer Inspector) opens an isolated studio for that one asset.
 *
 * Phase 2 PR 1 ships the **Articulated 3D Assembly Studio (`group3d`)**:
 * live turntable viewport (the real `ThreeVolumetricStage`, fed a
 * one-beat synthetic doc hydrated from the *draft* asset, with the Pack's
 * Skill v3 `lookDev3d` applied to the background), camera presets +
 * free-orbit, surface-variant pills with an Edit-SVG drawer, colour-slot
 * swatches (Pinned vs `{{palette.*}}`), accessory toggles, pose presets +
 * per-joint `Pivot3D` sliders (preview live, saveable into the preset),
 * part transform/colour editing, and the explode scrubber. `char3d` /
 * `cutout` get expression pills, `prop3d` gets exposed-param sliders;
 * their full studios land in Phase 2 PR 2. 2D kinds preview inside a film
 * Stage (their layers are DOM-side) — the canvas says so honestly.
 *
 * Every draft edit is a pure validated `assetEditing` operation with
 * undo/redo; **Save** swaps the asset into the pack at `revision + 1`
 * (store `mergePackUpdate` guarantees monotonicity), and Export emits the
 * Full `.pack.md` / `.zip` from the draft immediately.
 */
import React, { Suspense, lazy, useMemo, useState } from 'react';
import { Download, FileDown, Redo2, Save, Undo2, X } from 'lucide-react';
import { createBlankProjectRecord } from '../data/blankProject';
import { resolveAccessibleStagePalette } from '../stage/stageContrast';
import { MiniStageThumbnail } from '../stage/MiniStageThumbnail';
import { compileParametric } from '../parametric/sceneBridge';
import {
  material3dPresetSchema,
  stageLayerSchema,
  type BeatNode,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';
import type {
  AssetDefinition,
  Char3dAsset,
  CutoutAsset,
  EnvironmentAsset,
  Group3dAsset,
  PackManifest,
  Prop3dAsset,
  VectorAsset,
} from '../types/packSchema';
import {
  createPackRegistry,
  hydrateAssetRef,
  substitutePropScript,
} from './hydrateAssetRef';
import { brandKitPaletteTokens } from './hydrateDocument';
import {
  replaceAssetInPack,
  updateAccessoryDefault,
  updateAssetFace,
  updateChar3dHair,
  updateChar3dLocomotion,
  updateChar3dOutfit,
  updateChar3dProportions,
  updateChar3dSeed,
  updateCutoutWalkSpeed,
  updateColorSlot,
  updateCutoutRig,
  updateEnvironmentAtmosphere,
  updateGroup3dPart,
  updatePosePivot,
  updatePropMaterial,
  updateSurfaceVariantSvg,
  updateVectorPart,
  type AtmosphereFxKind,
  type EditResult,
  type SurfaceVariantChannel,
  type VectorAnimatableChannel,
} from './assetEditing';
import { exportPackMarkdown } from './packMarkdownIO';
import { buildPackZip } from './packImport';
import { getPackBinaries, installPack } from './packStore';

const ThreeVolumetricStage = lazy(() =>
  import('../stage/three/ThreeVolumetricStage').then((m) => ({ default: m.ThreeVolumetricStage })),
);

const CAMERA_PRESETS = [
  { id: 'front', label: 'Front', pitch: 2, yaw: 0, zoom: 1 },
  { id: 'three-quarter', label: '3/4', pitch: 14, yaw: 38, zoom: 1 },
  { id: 'side', label: 'Side', pitch: 4, yaw: 90, zoom: 1 },
  { id: 'back', label: 'Back', pitch: 10, yaw: 180, zoom: 1 },
  { id: 'face', label: 'Face Close-Up', pitch: 4, yaw: 0, zoom: 2.1 },
] as const;

type Vec3 = [number, number, number];

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const sectionTitle: React.CSSProperties = { fontSize: '13px', fontWeight: 800, marginBottom: '6px' };
const labelStyle: React.CSSProperties = { fontSize: '11px', color: 'var(--m2m-text-muted)', display: 'block' };
const inputStyle: React.CSSProperties = {
  background: 'var(--m2m-bg-inset)', border: '1px solid var(--m2m-border-subtle)',
  borderRadius: '6px', padding: '4px 6px', fontSize: '12px', color: 'var(--m2m-text-primary)', width: '100%',
};

export interface EditAssetCanvasProps {
  pack: PackManifest;
  assetRef: string;
  onClose: () => void;
  onSaved?: (saved: PackManifest) => void;
}

export const EditAssetCanvas: React.FC<EditAssetCanvasProps> = ({ pack, assetRef, onClose, onSaved }) => {
  const initialAsset = useMemo(
    () => pack.assets.find((a) => `${pack.id}/${a.kind}/${a.id}` === assetRef) ?? null,
    [pack, assetRef],
  );
  const [draft, setDraft] = useState<AssetDefinition | null>(() => (initialAsset ? clone(initialAsset) : null));
  const [past, setPast] = useState<AssetDefinition[]>([]);
  const [future, setFuture] = useState<AssetDefinition[]>([]);
  const [issues, setIssues] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  // Phase 2 PR 2 (v0.14.25): Prop Pre-Flight + 2D preview mode + env notes.
  const [preflight, setPreflight] = useState<string[]>([]);
  const [envMessage, setEnvMessage] = useState('');
  const [twoDMode, setTwoDMode] = useState<'dark' | 'light'>('dark');

  const [camera, setCamera] = useState<{ pitch: number; yaw: number; zoom: number }>({ pitch: 12, yaw: 32, zoom: 1 });
  const [freeOrbit, setFreeOrbit] = useState(false);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [previewPose, setPreviewPose] = useState<string | undefined>(undefined);
  const [previewPivots, setPreviewPivots] = useState<Record<string, Vec3>>({});
  const [previewVariants, setPreviewVariants] = useState<Record<string, string>>({});
  const [previewAccessories, setPreviewAccessories] = useState<Record<string, boolean>>({});
  const [previewExplode, setPreviewExplode] = useState(0);
  const [previewExpression, setPreviewExpression] = useState<string | undefined>(undefined);
  const [previewParams, setPreviewParams] = useState<Record<string, number>>({});
  // v0.17 (PR5): action-clip preview (Pack v1.2 actions override), cutaway
  // scrubber (frozen plane via equal start/end offsets), and Skill-rung
  // shading/edge preview toggles applied to the hydrated carrier's layer rung.
  const [previewClipId, setPreviewClipId] = useState<string | null>(null);
  const [previewCutaway, setPreviewCutaway] = useState<number | null>(null);
  const [previewShading, setPreviewShading] = useState('');
  const [previewEdge, setPreviewEdge] = useState('');
  const [svgDrawer, setSvgDrawer] = useState<{ groupId: string; variant: string; channel: SurfaceVariantChannel } | null>(null);
  const [svgDraft, setSvgDraft] = useState('');

  const group = draft?.kind === 'group3d' ? (draft as Group3dAsset) : null;
  const char3d = draft?.kind === 'char3d' ? (draft as Char3dAsset) : null;
  const cutout = draft?.kind === 'cutout' ? (draft as CutoutAsset) : null;
  const vector = draft?.kind === 'vector' ? (draft as VectorAsset) : null;
  const prop3d = draft?.kind === 'prop3d' ? (draft as Prop3dAsset) : null;
  const environment = draft?.kind === 'environment' ? (draft as EnvironmentAsset) : null;
  const materialOptions = useMemo(() => material3dPresetSchema.options, []);
  const activePartId = selectedPartId && group?.parts3d.some((p) => p.id === selectedPartId)
    ? selectedPartId
    : group?.parts3d[0]?.id ?? null;
  const activePart = group?.parts3d.find((p) => p.id === activePartId) ?? null;

  const pushDraft = (next: AssetDefinition) => {
    if (!draft) return;
    setPast((p) => [...p.slice(-49), draft]);
    setFuture([]);
    setDraft(next);
    setIssues([]);
  };
  const applyResult = (result: EditResult) => {
    if (result.ok) pushDraft(result.asset);
    else setIssues(result.issues);
  };
  const undo = () => {
    const previous = past[past.length - 1];
    if (!previous || !draft) return;
    setPast(past.slice(0, -1));
    setFuture((f) => [draft, ...f]);
    setDraft(previous);
  };
  const redo = () => {
    const next = future[0];
    if (!next || !draft) return;
    setFuture(future.slice(1));
    setPast((p) => [...p, draft]);
    setDraft(next);
  };

  // ── Preview: synthetic one-beat doc + draft hydration + lookDev3d ───────
  const preview = useMemo(() => {
    if (!draft) return null;
    try {
      const draftPack: PackManifest = {
        ...pack,
        assets: pack.assets.map((a) => (a.kind === draft.kind && a.id === draft.id ? draft : a)),
      };
      const carrierKind = draft.kind === 'char3d' || draft.kind === 'cutout' ? 'rig_anchor' : 'model3d';
      const carrier = stageLayerSchema.parse({
        id: 'asset-canvas-preview', kind: carrierKind, name: draft.name, x: 50, y: 58, widthPct: 64,
        assetRef,
        assetOverrides: {
          colorMode: 'auto',
          pose: previewPose,
          pivots: Object.keys(previewPivots).length > 0 ? previewPivots : undefined,
          surfaceVariants: Object.keys(previewVariants).length > 0 ? previewVariants : undefined,
          accessories: Object.keys(previewAccessories).length > 0 ? previewAccessories : undefined,
          explodeProgress: group?.supportsExplode ? previewExplode : undefined,
          // StageLayer assetOverrides expression type is the face enum; char3d pills only offer those.
          expression: previewExpression as never,
          paramValues: Object.keys(previewParams).length > 0 ? previewParams : undefined,
          actions: previewClipId ? [{ clipId: previewClipId, startSec: 0, blendSec: 0.15 }] : undefined,
          cutaway: previewCutaway !== null
            ? { enabled: true, mode: 'plane' as const, offsetStartM: 2 * (1 - previewCutaway), offsetEndM: 2 * (1 - previewCutaway) }
            : undefined,
        },
      });
      const skill = (pack.skill ?? {}) as Record<string, unknown>;
      const skillPalette = (skill.palette ?? {}) as Record<string, unknown>;
      const paletteEntries = Object.fromEntries(Object.entries(skillPalette).filter(([, v]) => typeof v === 'string'));
      const hydrated = hydrateAssetRef(carrier, createPackRegistry([draftPack]), {
        paletteTokens: { ...brandKitPaletteTokens(createBlankProjectRecord().doc), ...paletteEntries } as Record<string, string>,
        packBinaries: getPackBinaries(pack.id),
      });
      const layer = hydrated?.layer ?? null;
      if (layer) {
        if (previewShading) (layer as StageLayer).shadingMode = previewShading as never;
        if (previewEdge) (layer as StageLayer).edgeStyle = { mode: previewEdge } as never;
      }
      const extras = hydrated?.extraLayers ?? [];

      const base = createBlankProjectRecord().doc;
      const lookDev = (skill.lookDev3d ?? {}) as Record<string, unknown>;
      const postFxDefaults = (lookDev.postFxDefaults ?? {}) as Record<string, unknown>;
      const beat = clone(base.beats[0]) as BeatNode;
      beat.id = 'asset-preview-beat';
      beat.durationSec = 4;
      beat.layers = layer ? [layer, ...extras] : extras;
      if (hydrated?.background) {
        beat.backgroundOverride = { ...(beat.backgroundOverride ?? {}), ...hydrated.background, enabled: true } as BeatNode['backgroundOverride'];
      }
      const background = {
        ...base.background,
        ...(typeof lookDev.toneMapping === 'string' ? { toneMapping: lookDev.toneMapping } : {}),
        ...(typeof lookDev.exposure === 'number' ? { exposure: lookDev.exposure } : {}),
        ...(typeof lookDev.floorMode === 'string' ? { floorMode: lookDev.floorMode } : {}),
        ...(typeof lookDev.lightingRig === 'string' ? { lightingRig: lookDev.lightingRig } : {}),
        ...(typeof lookDev.envPreset === 'string' ? { envPreset: lookDev.envPreset } : {}),
        ...(typeof postFxDefaults.ssao === 'number'
          ? { postFx: { ...base.background.postFx, ssao: postFxDefaults.ssao } }
          : {}),
      };
      const doc = { ...base, beats: [beat], background } as MotionDoc;
      return { doc, beat, layer, extrasCount: extras.length };
    } catch {
      return null;
    }
  }, [draft, pack, assetRef, previewPose, previewPivots, previewVariants, previewAccessories, previewExplode, previewExpression, previewParams, group?.supportsExplode, previewClipId, previewCutaway, previewShading, previewEdge]);

  const palette = useMemo(
    () => (preview ? resolveAccessibleStagePalette(preview.doc, preview.beat) : null),
    [preview],
  );

  // ── Phase 2 PR 2: Prop Studio Pre-Flight (compiles the exact string the
  // renderer will compile, via the shared `substitutePropScript`). ────────
  const runPropPreflight = async () => {
    if (!prop3d) return;
    const skill = (pack.skill ?? {}) as Record<string, unknown>;
    const skillPalette = (skill.palette ?? {}) as Record<string, unknown>;
    const paletteEntries = Object.fromEntries(Object.entries(skillPalette).filter(([, v]) => typeof v === 'string'));
    const script = substitutePropScript(prop3d, { paramValues: previewParams } as never, {
      paletteTokens: { ...brandKitPaletteTokens(createBlankProjectRecord().doc), ...paletteEntries } as Record<string, string>,
    });
    const result = await compileParametric(script);
    const lines: string[] = [];
    if (result.ok) lines.push(`Pre-Flight OK — ${result.parts.length} part(s) compiled.`);
    for (const error of result.errors ?? []) lines.push(`Error: ${error}`);
    for (const warning of result.warnings ?? []) lines.push(`Warning: ${warning}`);
    for (const issue of result.issues ?? []) lines.push(`Issue: ${issue}`);
    if (!result.ok && lines.length === 0) lines.push('Pre-Flight failed (no diagnostics returned).');
    setPreflight(lines);
  };

  // ── Phase 2 PR 2: Dark/Light 2D preview doc for vector/component/environment.
  const twoDPreviewDoc = useMemo<MotionDoc | null>(() => {
    if (!preview) return null;
    const doc = clone(preview.doc) as MotionDoc;
    const beat = doc.beats[0];
    if (!beat) return doc;
    if (twoDMode === 'light') {
      beat.backgroundOverride = {
        ...(beat.backgroundOverride ?? {}),
        enabled: true,
        customBgColor: '#F2EFE6',
      } as BeatNode['backgroundOverride'];
    } else if (beat.backgroundOverride?.customBgColor === '#F2EFE6') {
      beat.backgroundOverride = { ...beat.backgroundOverride, customBgColor: undefined } as BeatNode['backgroundOverride'];
    }
    return doc;
  }, [preview, twoDMode]);

  if (!draft || !initialAsset) {
    return (
      <div className="m2m-card" style={{ padding: '18px' }} data-testid="edit-asset-canvas">
        <p>Asset <span className="m2m-mono">{assetRef}</span> was not found in pack <span className="m2m-mono">{pack.id}</span>.</p>
        <button type="button" className="m2m-btn" onClick={onClose}>Close</button>
      </div>
    );
  }

  const handleSave = () => {
    const nextPack = replaceAssetInPack(pack, draft);
    const outcome = installPack(nextPack, { mode: 'update', binaries: getPackBinaries(pack.id) });
    setNotice(`Saved "${outcome.saved.name}" at revision ${outcome.saved.revision}. Films referencing this asset now hydrate the edited version.`);
    onSaved?.(outcome.saved);
  };

  const handleExportMd = () => {
    const text = exportPackMarkdown(replaceAssetInPack(pack, draft), 'full');
    downloadBlob(new Blob([text], { type: 'text/markdown;charset=utf-8' }), `${pack.id}.pack.md`);
  };

  const handleExportZip = () => {
    void buildPackZip(replaceAssetInPack(pack, draft), getPackBinaries(pack.id))
      .then((blob) => downloadBlob(blob, `${pack.id}.zip`))
      .catch((error) => setIssues([`ZIP export failed: ${error instanceof Error ? error.message : String(error)}`]));
  };

  const openSvgDrawer = (groupId: string, variant: string) => {
    const variantGroup = group?.surfaceVariants.find((g) => g.variantGroupId === groupId);
    setSvgDrawer({ groupId, variant, channel: 'albedoSvg' });
    setSvgDraft(variantGroup?.variants[variant]?.albedoSvg ?? '');
  };

  const selectedPivotIds = useMemo(() => {
    if (!group) return [];
    const ids = new Set<string>(group.exposedPivots.map((p) => p.partId));
    const preset = group.posePresets.find((p) => p.poseId === previewPose);
    if (preset) for (const partId of Object.keys(preset.pivots)) ids.add(partId);
    for (const partId of Object.keys(previewPivots)) ids.add(partId);
    return [...ids];
  }, [group, previewPose, previewPivots]);

  const pivotValue = (partId: string): Vec3 => {
    if (previewPivots[partId]) return previewPivots[partId];
    const preset = group?.posePresets.find((p) => p.poseId === previewPose);
    return preset?.pivots[partId]?.rotation ?? [0, 0, 0];
  };

  const savePivotsIntoPose = () => {
    if (!previewPose) return;
    let result: EditResult = { ok: true, asset: draft };
    for (const partId of selectedPivotIds) {
      if (!result.ok) break;
      result = updatePosePivot(result.asset, previewPose, partId, pivotValue(partId));
    }
    applyResult(result);
    if (result.ok) setNotice(`Saved pivot rotations into pose "${previewPose}".`);
  };

  // Phase 2 PR 2 shared studio controls (all writes go through validated ops).
  const sliderRow = (
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    decimals: number,
    onValue: (v: number) => void,
  ) => (
    <div key={label} style={{ display: 'grid', gridTemplateColumns: '130px 1fr 64px', gap: '8px', alignItems: 'center', marginBottom: '5px' }}>
      <span style={{ fontSize: '12px' }}>{label}</span>
      <input
        type="range" min={min} max={max} step={step}
        aria-label={label}
        value={value}
        onChange={(e) => onValue(Number(e.target.value))}
      />
      <span className="m2m-mono" style={{ fontSize: '11px' }}>{value.toFixed(decimals)}</span>
    </div>
  );

  const hexField = (label: string, value: string | undefined, fallback: string, onHex: (v: string) => void) => (
    <div key={label} style={{ display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '5px' }}>
      <span style={{ fontSize: '12px', minWidth: '120px' }}>{label}</span>
      <input
        type="color"
        aria-label={`${label} picker`}
        value={/^#[0-9a-fA-F]{6}$/.test(value ?? '') ? (value as string) : fallback}
        onChange={(e) => onHex(e.target.value.toUpperCase())}
      />
      <input
        type="text"
        aria-label={`${label} hex`}
        style={{ ...inputStyle, width: '110px' }}
        value={value ?? ''}
        placeholder={fallback}
        onChange={(e) => {
          const v = e.target.value.trim().toUpperCase();
          if (/^#[0-9A-F]{6}$/.test(v)) onHex(v);
        }}
      />
    </div>
  );

  const faceSection = (char3d || cutout) && (
    <section data-testid="edit-asset-face">
      <div style={sectionTitle}>Face</div>
      {hexField('Skin colour', ((char3d ?? cutout)?.face?.skinColor as string | undefined), '#F6C79A', (v) => applyResult(updateAssetFace(draft, { skinColor: v })))}
      {hexField('Eye colour', ((char3d ?? cutout)?.face?.eyeColor as string | undefined), '#2B3A67', (v) => applyResult(updateAssetFace(draft, { eyeColor: v })))}
      {hexField('Brow colour', ((char3d ?? cutout)?.face?.browColor as string | undefined), '#2A2118', (v) => applyResult(updateAssetFace(draft, { browColor: v })))}
      <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: '8px', alignItems: 'center', marginBottom: '6px' }}>
        <span style={{ fontSize: '12px' }}>Default expression</span>
        <select
          aria-label="Default expression"
          style={inputStyle}
          value={((char3d ?? cutout)?.face?.defaultExpression as string | undefined) ?? 'neutral'}
          onChange={(e) => applyResult(updateAssetFace(draft, { defaultExpression: e.target.value as 'neutral' | 'focused' | 'smirk' | 'glow' }))}
        >
          <option value="neutral">neutral</option>
          <option value="focused">focused</option>
          <option value="smirk">smirk</option>
          <option value="glow">glow</option>
        </select>
      </div>
      {(['blush', 'freckles', 'hatching'] as const).map((flag) => (
        <label key={flag} style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '12.5px', marginBottom: '5px' }}>
          <input
            type="checkbox"
            checked={Boolean(((char3d ?? cutout)?.face?.[flag] as boolean | undefined))}
            onChange={(e) => applyResult(updateAssetFace(draft, { [flag]: e.target.checked }))}
          />
          <span>{flag}</span>
        </label>
      ))}
    </section>
  );

  const is3dPreviewable = draft.kind !== 'vector' && draft.kind !== 'component';

  return (
    <div
      data-testid="edit-asset-canvas"
      role="dialog"
      aria-modal="true"
      aria-label={`Edit asset ${draft.name}`}
      style={{
        position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(8, 10, 18, 0.66)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '12px',
      }}
      onClick={onClose}
    >
      <div
        className="m2m-card"
        style={{
          width: 'min(1180px, 98vw)', maxHeight: '94vh', overflowY: 'auto',
          padding: '16px', background: 'var(--m2m-bg-surface)',
          display: 'flex', flexDirection: 'column', gap: '12px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
          <div>
            <div className="m2m-label">EDIT ASSET CANVAS · {draft.kind.toUpperCase()}</div>
            <h3 style={{ margin: '2px 0 0', fontSize: '17px', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--m2m-text-primary)' }}>
              {draft.name}
            </h3>
            <div className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>{assetRef} · pack r{pack.revision}</div>
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" className="m2m-btn" data-testid="edit-asset-undo" disabled={past.length === 0} onClick={undo} title="Undo (Ctrl+Z)">
              <Undo2 size={13} /> Undo
            </button>
            <button type="button" className="m2m-btn" data-testid="edit-asset-redo" disabled={future.length === 0} onClick={redo} title="Redo (Ctrl+Shift+Z)">
              <Redo2 size={13} /> Redo
            </button>
            <button type="button" className="m2m-btn" data-testid="edit-asset-export-md" onClick={handleExportMd}>
              <FileDown size={13} /> .pack.md
            </button>
            <button type="button" className="m2m-btn" data-testid="edit-asset-export-zip" onClick={handleExportZip}>
              <Download size={13} /> .zip
            </button>
            <button type="button" className="m2m-btn m2m-btn-primary" data-testid="edit-asset-save" onClick={handleSave}>
              <Save size={13} /> Save to Pack
            </button>
            <button type="button" className="m2m-icon-btn" aria-label="Close Edit Asset Canvas" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', alignItems: 'flex-start' }}>
          {/* Turntable */}
          <div style={{ flex: '1 1 420px', minWidth: '300px' }}>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '8px' }}>
              {CAMERA_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`m2m-btn ${!freeOrbit && camera.yaw === preset.yaw && camera.zoom === preset.zoom ? 'm2m-btn-primary' : ''}`}
                  style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
                  onClick={() => { setFreeOrbit(false); setCamera({ pitch: preset.pitch, yaw: preset.yaw, zoom: preset.zoom }); }}
                >
                  {preset.label}
                </button>
              ))}
              <label style={{ fontSize: '12px', display: 'inline-flex', gap: '5px', alignItems: 'center' }}>
                <input type="checkbox" checked={freeOrbit} onChange={(e) => setFreeOrbit(e.target.checked)} />
                Free orbit (drag)
              </label>
            </div>
            <div
              data-testid="edit-asset-preview"
              style={{
                position: 'relative', width: '100%', aspectRatio: '4 / 3', borderRadius: 'var(--m2m-radius-md)',
                overflow: 'hidden', border: '1px solid var(--m2m-border-subtle)', background: 'var(--m2m-bg-inset)',
              }}
            >
              {is3dPreviewable && preview && palette ? (
                <Suspense fallback={<div style={{ padding: '16px', fontSize: '12px' }}>Loading turntable…</div>}>
                  <ThreeVolumetricStage
                    doc={preview.doc}
                    beat={preview.beat}
                    palette={palette}
                    timeSec={0.4}
                    localSec={0.4}
                    localProgress={0.1}
                    isPlaying={false}
                    camPitchDeg={camera.pitch}
                    camYawDeg={camera.yaw}
                    camRollDeg={0}
                    camZoom={camera.zoom}
                    width={640}
                    height={480}
                    freeOrbit={freeOrbit}
                    projectKey={`edit-asset:${assetRef}`}
                  />
                </Suspense>
              ) : twoDPreviewDoc && (draft.kind === 'vector' || draft.kind === 'component') ? (
                <div data-testid="edit-asset-2d-preview" style={{ width: '100%', height: '100%' }}>
                  <MiniStageThumbnail doc={twoDPreviewDoc} heightPx={360} />
                </div>
              ) : (
                <div style={{ padding: '18px', fontSize: '13px', color: 'var(--m2m-text-secondary)', lineHeight: 1.55 }}>
                  {draft.kind === 'vector' || draft.kind === 'component'
                    ? '2D kinds render as DOM layers inside a film Stage — reference this asset in any beat to preview it live. Colour-slot and part bindings below still edit the stored definition.'
                    : 'Preview unavailable for this asset state.'}
                  {preview && preview.extrasCount > 0 && (
                    <div style={{ marginTop: '6px' }}>({preview.extrasCount} companion layer{preview.extrasCount === 1 ? '' : 's'} attached in film hydration.)</div>
                  )}
                </div>
              )}
            </div>
            {(draft.kind === 'vector' || draft.kind === 'component' || draft.kind === 'environment') && (
              <div data-testid="edit-asset-2d-mode" style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '8px' }}>
                <span style={{ fontSize: '12px', color: 'var(--m2m-text-muted)' }}>2D preview ground:</span>
                {(['dark', 'light'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`m2m-btn ${twoDMode === mode ? 'm2m-btn-primary' : ''}`}
                    style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
                    onClick={() => setTwoDMode(mode)}
                  >
                    {mode === 'dark' ? 'Dark' : 'Light'}
                  </button>
                ))}
              </div>
            )}
            {(pack.skill as Record<string, unknown> | undefined)?.lookDev3d ? (
              <div style={{ fontSize: '11px', color: 'var(--m2m-text-muted)', marginTop: '6px' }}>
                Turntable uses this Pack&apos;s Skill v3 <span className="m2m-mono">lookDev3d</span> lighting/tone mapping.
              </div>
            ) : null}
          </div>

          {/* Controls */}
          <div style={{ flex: '1 1 360px', minWidth: '300px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {group && (
              <>
                <section data-testid="edit-asset-parts">
                  <div style={sectionTitle}>Parts · <span className="m2m-mono">{group.parts3d.length}</span></div>
                  <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginBottom: '8px' }}>
                    {group.parts3d.map((part) => (
                      <button
                        key={part.id}
                        type="button"
                        data-testid={`edit-asset-part-${part.id}`}
                        className={`m2m-btn m2m-mono ${part.id === activePartId ? 'm2m-btn-primary' : ''}`}
                        style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
                        onClick={() => setSelectedPartId(part.id)}
                      >
                        {part.id}
                      </button>
                    ))}
                  </div>
                  {activePart && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                      {(['position', 'rotation', 'scale'] as const).map((field) => (
                        <div key={field}>
                          <span style={labelStyle}>{field} (x/y/z)</span>
                          <div style={{ display: 'flex', gap: '4px' }}>
                            {([0, 1, 2] as const).map((axis) => {
                              const current = ((activePart[field] as Vec3 | undefined) ?? [field === 'scale' ? 1 : 0, field === 'scale' ? 1 : 0, field === 'scale' ? 1 : 0])[axis];
                              return (
                                <input
                                  key={axis}
                                  type="number"
                                  step={field === 'rotation' ? 1 : 0.05}
                                  aria-label={`${field} ${'xyz'[axis]}`}
                                  style={inputStyle}
                                  value={Number(current.toFixed(3))}
                                  onChange={(e) => {
                                    const value = Number(e.target.value);
                                    if (!Number.isFinite(value) || !activePart) return;
                                    const baseVec: Vec3 = [...(((activePart[field] as Vec3 | undefined) ?? [field === 'scale' ? 1 : 0, field === 'scale' ? 1 : 0, field === 'scale' ? 1 : 0]))] as Vec3;
                                    baseVec[axis] = value;
                                    applyResult(updateGroup3dPart(draft, activePart.id, { [field]: baseVec }));
                                  }}
                                />
                              );
                            })}
                          </div>
                        </div>
                      ))}
                      <div>
                        <span style={labelStyle}>Part colour</span>
                        <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                          <input
                            type="color"
                            aria-label="Part colour picker"
                            value={/^#[0-9a-fA-F]{6}$/.test(activePart.primitiveColor ?? '') ? (activePart.primitiveColor as string) : '#888888'}
                            onChange={(e) => applyResult(updateGroup3dPart(draft, activePart.id, { primitiveColor: e.target.value.toUpperCase() }))}
                          />
                          <input
                            type="text"
                            aria-label="Part colour hex"
                            style={inputStyle}
                            value={activePart.primitiveColor ?? ''}
                            onChange={(e) => {
                              const value = e.target.value.trim().toUpperCase();
                              if (/^#[0-9A-F]{6}$/.test(value)) applyResult(updateGroup3dPart(draft, activePart.id, { primitiveColor: value }));
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </section>

                {group.surfaceVariants.length > 0 && (
                  <section data-testid="edit-asset-variants">
                    <div style={sectionTitle}>Surface variants</div>
                    {group.surfaceVariants.map((variantGroup) => (
                      <div key={variantGroup.variantGroupId} style={{ marginBottom: '8px' }}>
                        <div className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>
                          {variantGroup.variantGroupId} → {variantGroup.targetPartId}
                        </div>
                        <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginTop: '4px' }}>
                          {Object.keys(variantGroup.variants).map((variantName) => {
                            const active = (previewVariants[variantGroup.variantGroupId] ?? variantGroup.defaultVariant) === variantName;
                            return (
                              <span key={variantName} style={{ display: 'inline-flex', gap: '2px' }}>
                                <button
                                  type="button"
                                  className={`m2m-btn ${active ? 'm2m-btn-primary' : ''}`}
                                  style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
                                  onClick={() => setPreviewVariants((prev) => ({ ...prev, [variantGroup.variantGroupId]: variantName }))}
                                >
                                  {variantName}
                                </button>
                                <button
                                  type="button"
                                  className="m2m-btn"
                                  style={{ fontSize: '11px', height: '26px', padding: '0 7px' }}
                                  title={`Edit SVG for ${variantName}`}
                                  onClick={() => openSvgDrawer(variantGroup.variantGroupId, variantName)}
                                >
                                  Edit SVG
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                    {svgDrawer && (
                      <div data-testid="edit-asset-svg-drawer" style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' }}>
                        <span style={labelStyle}>
                          {svgDrawer.groupId} / {svgDrawer.variant} — SVG channel
                        </span>
                        <select
                          aria-label="SVG channel"
                          style={inputStyle}
                          value={svgDrawer.channel}
                          onChange={(e) => {
                            const channel = e.target.value as SurfaceVariantChannel;
                            const variant = group.surfaceVariants.find((g) => g.variantGroupId === svgDrawer.groupId)?.variants[svgDrawer.variant];
                            setSvgDrawer({ ...svgDrawer, channel });
                            setSvgDraft(variant?.[channel] ?? '');
                          }}
                        >
                          {(['albedoSvg', 'alphaSvg', 'roughnessSvg', 'bumpSvg', 'emissiveSvg'] as const).map((channel) => (
                            <option key={channel} value={channel}>{channel}</option>
                          ))}
                        </select>
                        <textarea
                          aria-label="Variant SVG"
                          rows={5}
                          style={{ ...inputStyle, fontFamily: 'var(--m2m-font-mono, monospace)' }}
                          value={svgDraft}
                          onChange={(e) => setSvgDraft(e.target.value)}
                        />
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            type="button"
                            className="m2m-btn m2m-btn-primary"
                            style={{ fontSize: '12px' }}
                            onClick={() => {
                              applyResult(updateSurfaceVariantSvg(draft, svgDrawer.groupId, svgDrawer.variant, svgDrawer.channel, svgDraft.trim() ? svgDraft : null));
                              setSvgDrawer(null);
                            }}
                          >
                            Apply SVG
                          </button>
                          <button type="button" className="m2m-btn" style={{ fontSize: '12px' }} onClick={() => setSvgDrawer(null)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                )}

                <section data-testid="edit-asset-poses">
                  <div style={sectionTitle}>Poses &amp; pivots</div>
                  <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginBottom: '8px' }}>
                    <button
                      type="button"
                      className={`m2m-btn ${!previewPose ? 'm2m-btn-primary' : ''}`}
                      style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
                      onClick={() => setPreviewPose(undefined)}
                    >
                      (none)
                    </button>
                    {group.posePresets.map((preset) => (
                      <button
                        key={preset.poseId}
                        type="button"
                        className={`m2m-btn ${previewPose === preset.poseId ? 'm2m-btn-primary' : ''}`}
                        style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
                        onClick={() => setPreviewPose(preset.poseId)}
                      >
                        {preset.label ?? preset.poseId}
                      </button>
                    ))}
                  </div>
                  {selectedPivotIds.map((partId) => {
                    const value = pivotValue(partId);
                    return (
                      <div key={partId} style={{ display: 'grid', gridTemplateColumns: '110px 1fr 1fr 1fr', gap: '6px', alignItems: 'center', marginBottom: '4px' }}>
                        <span className="m2m-mono" style={{ fontSize: '11px' }}>{partId}</span>
                        {([0, 1, 2] as const).map((axis) => (
                          <input
                            key={axis}
                            type="range"
                            min={-180}
                            max={180}
                            step={1}
                            aria-label={`${partId} rotation ${'xyz'[axis]}`}
                            value={value[axis]}
                            onChange={(e) => {
                              const next = [...value] as Vec3;
                              next[axis] = Number(e.target.value);
                              setPreviewPivots((prev) => ({ ...prev, [partId]: next }));
                            }}
                          />
                        ))}
                      </div>
                    );
                  })}
                  {previewPose && selectedPivotIds.length > 0 && (
                    <button type="button" className="m2m-btn" style={{ fontSize: '12px', marginTop: '4px' }} onClick={savePivotsIntoPose}>
                      Save pivots into pose “{previewPose}”
                    </button>
                  )}
                  {group.supportsExplode && (
                    <div style={{ marginTop: '10px' }}>
                      <span style={labelStyle}>Explode ({previewExplode.toFixed(2)})</span>
                      <input
                        type="range" min={0} max={1} step={0.01}
                        aria-label="Explode progress"
                        style={{ width: '100%' }}
                        value={previewExplode}
                        onChange={(e) => setPreviewExplode(Number(e.target.value))}
                      />
                    </div>
                  )}
                </section>

                <section data-testid="edit-asset-v017">
                  <div style={sectionTitle}>Actions, sockets &amp; look-dev (v0.17)</div>
                  <span style={labelStyle}>Action clips</span>
                  {(group.actionClips ?? []).length === 0 ? (
                    <p style={{ fontSize: '11px', color: 'var(--m2m-text-muted)', margin: '0 0 8px' }}>
                      No action clips on this asset — authors add them in the Pack markdown (Pack v1.2).
                    </p>
                  ) : (
                    <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginBottom: '8px' }}>
                      <button
                        type="button"
                        className={`m2m-btn ${!previewClipId ? 'm2m-btn-primary' : ''}`}
                        style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
                        onClick={() => setPreviewClipId(null)}
                      >
                        (none)
                      </button>
                      {group.actionClips!.map((clip) => (
                        <button
                          key={clip.id}
                          type="button"
                          className={`m2m-btn ${previewClipId === clip.id ? 'm2m-btn-primary' : ''}`}
                          style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
                          onClick={() => setPreviewClipId(previewClipId === clip.id ? null : clip.id)}
                        >
                          {clip.id} · {clip.durationSec}s
                        </button>
                      ))}
                    </div>
                  )}
                  {group.gaitProfile && (
                    <p style={{ fontSize: '11px', color: 'var(--m2m-text-muted)', margin: '0 0 8px' }}>Gait profile: {group.gaitProfile}</p>
                  )}
                  <span style={labelStyle}>Attach sockets</span>
                  {(group.attachSockets ?? []).length === 0 ? (
                    <p style={{ fontSize: '11px', color: 'var(--m2m-text-muted)', margin: '0 0 8px' }}>
                      No attach sockets on this asset.
                    </p>
                  ) : (
                    <div style={{ fontSize: '11px', marginBottom: '8px' }}>
                      {group.attachSockets!.map((socket) => (
                        <div key={socket.id}>
                          <span className="m2m-mono">socket:{socket.id}</span> on {socket.parentPartId ?? '(root)'} at [{socket.localPosM.map((n) => n.toFixed(2)).join(', ')}]
                        </div>
                      ))}
                      <div style={{ color: 'var(--m2m-text-muted)' }}>Socket pivots materialize at hydration as generated <span className="m2m-mono">socket:&lt;id&gt;</span> parts — attachTo targets them via <span className="m2m-mono">partId: &quot;socket:&lt;id&gt;&quot;</span>.</div>
                    </div>
                  )}
                  <span style={labelStyle}>Cutaway / X-Ray ({previewCutaway === null ? 'off' : `${Math.round(previewCutaway * 100)}%`})</span>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '8px' }}>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      aria-label="Cutaway sweep"
                      style={{ flex: 1 }}
                      value={previewCutaway ?? 0}
                      onChange={(e) => setPreviewCutaway(Number(e.target.value))}
                    />
                    <button type="button" className="m2m-btn" style={{ fontSize: '11px', height: '26px', padding: '0 9px' }} onClick={() => setPreviewCutaway(null)}>
                      Off
                    </button>
                  </div>
                  <span style={labelStyle}>Shading (Skill-preview override)</span>
                  <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginBottom: '8px' }}>
                    <button
                      type="button"
                      className={`m2m-btn ${!previewShading ? 'm2m-btn-primary' : ''}`}
                      style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
                      onClick={() => setPreviewShading('')}
                    >
                      Skill default
                    </button>
                    {['pbr', 'celQuantized', 'matteClay', 'technicalFlat'].map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        className={`m2m-btn ${previewShading === mode ? 'm2m-btn-primary' : ''}`}
                        style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
                        onClick={() => setPreviewShading(mode)}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                  <span style={labelStyle}>Edge style (Skill-preview override)</span>
                  <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginBottom: '8px' }}>
                    <button
                      type="button"
                      className={`m2m-btn ${!previewEdge ? 'm2m-btn-primary' : ''}`}
                      style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
                      onClick={() => setPreviewEdge('')}
                    >
                      Skill default
                    </button>
                    {['none', 'crease', 'silhouetteHull', 'creaseAndHull', 'screenEdge'].map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        className={`m2m-btn ${previewEdge === mode ? 'm2m-btn-primary' : ''}`}
                        style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
                        onClick={() => setPreviewEdge(mode)}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </section>
              </>
            )}

            {(draft.colorSlots ?? []).length > 0 && (
              <section data-testid="edit-asset-colorslots">
                <div style={sectionTitle}>Colour slots</div>
                {draft.colorSlots!.map((slot) => {
                  const isToken = slot.mode === 'paletteToken';
                  return (
                    <div key={slot.slotId} style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '12px', minWidth: '120px' }}>
                        {slot.label} <span className="m2m-mono" style={{ color: 'var(--m2m-text-muted)' }}>{slot.slotId}</span>
                      </span>
                      <select
                        aria-label={`Colour binding for ${slot.slotId}`}
                        style={{ ...inputStyle, width: 'auto' }}
                        value={slot.mode}
                        onChange={(e) => applyResult(updateColorSlot(draft, slot.slotId, { mode: e.target.value as 'pinned' | 'paletteToken' }))}
                      >
                        <option value="pinned">Pinned hex</option>
                        <option value="paletteToken">Adaptive {'{{palette.*}}'}</option>
                      </select>
                      {isToken ? (
                        <input
                          type="text"
                          aria-label={`Palette token for ${slot.slotId}`}
                          style={{ ...inputStyle, width: '170px' }}
                          value={slot.value}
                          onChange={(e) => applyResult(updateColorSlot(draft, slot.slotId, { value: e.target.value }))}
                        />
                      ) : (
                        <>
                          <input
                            type="color"
                            aria-label={`Colour for ${slot.slotId}`}
                            value={/^#[0-9a-fA-F]{6}$/.test(slot.value) ? slot.value : '#888888'}
                            onChange={(e) => applyResult(updateColorSlot(draft, slot.slotId, { value: e.target.value.toUpperCase() }))}
                          />
                          <input
                            type="text"
                            aria-label={`Hex colour for ${slot.slotId}`}
                            style={{ ...inputStyle, width: '110px' }}
                            value={slot.value}
                            onChange={(e) => {
                              const value = e.target.value.trim().toUpperCase();
                              if (/^#[0-9A-F]{6}$/.test(value)) applyResult(updateColorSlot(draft, slot.slotId, { value }));
                            }}
                          />
                        </>
                      )}
                    </div>
                  );
                })}
              </section>
            )}

            {group && group.accessoryToggles.length > 0 && (
              <section data-testid="edit-asset-accessories">
                <div style={sectionTitle}>Accessories (defaults)</div>
                {group.accessoryToggles.map((toggle) => (
                  <label key={toggle.accessoryId} style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '12.5px', marginBottom: '5px' }}>
                    <input
                      type="checkbox"
                      checked={previewAccessories[toggle.accessoryId] ?? toggle.defaultVisible}
                      onChange={(e) => {
                        setPreviewAccessories((prev) => ({ ...prev, [toggle.accessoryId]: e.target.checked }));
                        applyResult(updateAccessoryDefault(draft, toggle.accessoryId, e.target.checked));
                      }}
                    />
                    <span className="m2m-mono">{toggle.accessoryId}</span>
                    <span style={{ color: 'var(--m2m-text-muted)' }}>hides: {toggle.rootPartIds.join(', ')}</span>
                  </label>
                ))}
              </section>
            )}

            {(draft.kind === 'char3d' || draft.kind === 'cutout') && (
              <section data-testid="edit-asset-expressions">
                <div style={sectionTitle}>Expressions</div>
                <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                  {(draft.kind === 'char3d' ? draft.exposedExpressions : (['neutral', 'focused', 'smirk', 'glow'] as const)).map((expression) => (
                    <button
                      key={expression}
                      type="button"
                      className={`m2m-btn ${previewExpression === expression ? 'm2m-btn-primary' : ''}`}
                      style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
                      onClick={() => setPreviewExpression(expression)}
                    >
                      {expression}
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--m2m-text-muted)', marginTop: '5px' }}>
                  Proportions, hair, outfit, face paint and locomotion edit in the Character/Cutout + Face studios below.
                </div>
              </section>
            )}

            {draft.kind === 'prop3d' && draft.exposedParams.length > 0 && (
              <section data-testid="edit-asset-params">
                <div style={sectionTitle}>Parameters</div>
                {draft.exposedParams.map((param) => {
                  const value = previewParams[param.name] ?? param.defaultValue;
                  return (
                    <div key={param.name} style={{ display: 'grid', gridTemplateColumns: '130px 1fr 64px', gap: '8px', alignItems: 'center', marginBottom: '5px' }}>
                      <span style={{ fontSize: '12px' }}>{param.label} <span className="m2m-mono" style={{ color: 'var(--m2m-text-muted)' }}>{param.name}</span></span>
                      <input
                        type="range"
                        min={param.min}
                        max={param.max}
                        step={param.step}
                        aria-label={`Parameter ${param.name}`}
                        value={value}
                        onChange={(e) => setPreviewParams((prev) => ({ ...prev, [param.name]: Number(e.target.value) }))}
                      />
                      <span className="m2m-mono" style={{ fontSize: '11px' }}>{value.toFixed(2)}</span>
                    </div>
                  );
                })}
              </section>
            )}

            {char3d && (
              <section data-testid="edit-asset-character-studio">
                <div style={sectionTitle}>Character Studio</div>
                <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: '8px', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '12px' }}>Rig seed</span>
                  <input
                    type="number" min={0} max={2147483647} step={1}
                    aria-label="Rig seed"
                    style={inputStyle}
                    value={char3d.rig.seed}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isInteger(v) && v >= 0 && v <= 2147483647) applyResult(updateChar3dSeed(draft, v));
                    }}
                  />
                </div>
                <div style={{ fontSize: '12px', fontWeight: 700, margin: '6px 0 4px' }}>Proportions</div>
                {sliderRow('Heights (m)', char3d.rig.proportions.height, 0.6, 3.5, 0.01, 2, (v) => applyResult(updateChar3dProportions(draft, { height: v })))}
                {sliderRow('Heads tall', char3d.rig.proportions.heads, 2.5, 9.5, 0.1, 1, (v) => applyResult(updateChar3dProportions(draft, { heads: v })))}
                {sliderRow('Shoulder width', char3d.rig.proportions.shoulderWidth, 0.15, 1.2, 0.01, 2, (v) => applyResult(updateChar3dProportions(draft, { shoulderWidth: v })))}
                {sliderRow('Chest depth', char3d.rig.proportions.chestDepth, 0.1, 0.8, 0.01, 2, (v) => applyResult(updateChar3dProportions(draft, { chestDepth: v })))}
                {sliderRow('Waist width', char3d.rig.proportions.waistWidth, 0.15, 1.2, 0.01, 2, (v) => applyResult(updateChar3dProportions(draft, { waistWidth: v })))}
                {sliderRow('Hip width', char3d.rig.proportions.hipWidth, 0.15, 1.2, 0.01, 2, (v) => applyResult(updateChar3dProportions(draft, { hipWidth: v })))}
                {sliderRow('Torso length', char3d.rig.proportions.torsoLen, 0.2, 1.5, 0.01, 2, (v) => applyResult(updateChar3dProportions(draft, { torsoLen: v })))}
                {sliderRow('Leg length', char3d.rig.proportions.legLen, 0.2, 1.8, 0.01, 2, (v) => applyResult(updateChar3dProportions(draft, { legLen: v })))}
                {sliderRow('Arm length', char3d.rig.proportions.armLen, 0.2, 1.5, 0.01, 2, (v) => applyResult(updateChar3dProportions(draft, { armLen: v })))}
                {sliderRow('Head size', char3d.rig.proportions.headSize, 0.12, 0.7, 0.01, 2, (v) => applyResult(updateChar3dProportions(draft, { headSize: v })))}
                <div style={{ fontSize: '12px', fontWeight: 700, margin: '10px 0 4px' }}>Hair &amp; outfit</div>
                <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: '8px', alignItems: 'center', marginBottom: '6px' }}>
                  <span style={{ fontSize: '12px' }}>Hair style</span>
                  <select aria-label="Hair style" style={inputStyle} value={char3d.rig.hair.style}
                    onChange={(e) => applyResult(updateChar3dHair(draft, { style: e.target.value as 'spikyAnime' | 'brimmedCap' | 'bob' | 'shortCrop' | 'bald' }))}>
                    <option value="spikyAnime">spikyAnime</option>
                    <option value="brimmedCap">brimmedCap</option>
                    <option value="bob">bob</option>
                    <option value="shortCrop">shortCrop</option>
                    <option value="bald">bald</option>
                  </select>
                </div>
                {hexField('Hair colour', char3d.rig.hair.colorHex, '#151A26', (v) => applyResult(updateChar3dHair(draft, { colorHex: v })))}
                {char3d.rig.hair.style === 'spikyAnime' && sliderRow('Hair spikes', char3d.rig.hair.spikes, 4, 36, 1, 0, (v) => applyResult(updateChar3dHair(draft, { spikes: Math.round(v) })))}
                <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: '8px', alignItems: 'center', marginBottom: '6px', marginTop: '6px' }}>
                  <span style={{ fontSize: '12px' }}>Outfit style</span>
                  <select aria-label="Outfit style" style={inputStyle} value={char3d.rig.outfit.style}
                    onChange={(e) => applyResult(updateChar3dOutfit(draft, { style: e.target.value as 'trenchCoat' | 'apronShirt' | 'jacket' | 'tunic' }))}>
                    <option value="trenchCoat">trenchCoat</option>
                    <option value="apronShirt">apronShirt</option>
                    <option value="jacket">jacket</option>
                    <option value="tunic">tunic</option>
                  </select>
                </div>
                {hexField('Coat colour', char3d.rig.outfit.coatColorHex, '#3B4252', (v) => applyResult(updateChar3dOutfit(draft, { coatColorHex: v })))}
                {hexField('Shirt colour', char3d.rig.outfit.shirtColorHex, '#F5E6D3', (v) => applyResult(updateChar3dOutfit(draft, { shirtColorHex: v })))}
                {hexField('Pants colour', char3d.rig.outfit.pantsColorHex, '#1A1F2B', (v) => applyResult(updateChar3dOutfit(draft, { pantsColorHex: v })))}
                {hexField('Boot colour', char3d.rig.outfit.bootColorHex, '#0C0F14', (v) => applyResult(updateChar3dOutfit(draft, { bootColorHex: v })))}
                {hexField('Trim colour', char3d.rig.outfit.trimColorHex, '#22D3EE', (v) => applyResult(updateChar3dOutfit(draft, { trimColorHex: v })))}
                {(['highCollar', 'coatTails'] as const).map((flag) => (
                  <label key={flag} style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '12.5px', marginBottom: '5px' }}>
                    <input type="checkbox" checked={char3d.rig.outfit[flag]}
                      onChange={(e) => applyResult(updateChar3dOutfit(draft, { [flag]: e.target.checked }))} />
                    <span>{flag === 'highCollar' ? 'High collar' : 'Coat tails'}</span>
                  </label>
                ))}
                <div style={{ fontSize: '12px', fontWeight: 700, margin: '10px 0 4px' }}>Locomotion</div>
                {sliderRow('Walk speed (m/s)', char3d.rig.locomotion?.speedMps ?? 0.7, 0, 10, 0.05, 2, (v) => applyResult(updateChar3dLocomotion(draft, { speedMps: v })))}
                {sliderRow('Stride ratio', char3d.rig.locomotion?.strideLengthRatio ?? 0.58, 0.2, 1.2, 0.01, 2, (v) => applyResult(updateChar3dLocomotion(draft, { strideLengthRatio: v })))}
                {sliderRow('Pelvis bob', char3d.rig.locomotion?.pelvisBobAmp ?? 0.034, 0, 0.08, 0.001, 3, (v) => applyResult(updateChar3dLocomotion(draft, { pelvisBobAmp: v })))}
                {sliderRow('Breath (Hz)', char3d.rig.locomotion?.idleBreathHz ?? 0.25, 0.1, 2, 0.01, 2, (v) => applyResult(updateChar3dLocomotion(draft, { idleBreathHz: v })))}
              </section>
            )}

            {cutout && (
              <section data-testid="edit-asset-cutout-studio">
                <div style={sectionTitle}>Cutout Studio</div>
                {sliderRow('Height (m)', cutout.rig.height, 0.2, 10, 0.05, 2, (v) => applyResult(updateCutoutRig(draft, { height: v })))}
                {sliderRow('Walk speed (m/s)', cutout.rig.walkRange?.speedMps ?? 0.75, 0, 10, 0.05, 2, (v) => applyResult(updateCutoutWalkSpeed(draft, v)))}
                {sliderRow('Overhead swap (°)', cutout.rig.overheadSwapDeg, 30, 85, 1, 0, (v) => applyResult(updateCutoutRig(draft, { overheadSwapDeg: v })))}
                {sliderRow('Tilt start (°)', cutout.rig.tiltStartDeg, 10, 70, 1, 0, (v) => applyResult(updateCutoutRig(draft, { tiltStartDeg: v })))}
                {hexField('Shadow colour', cutout.rig.shadowColorHex, '#263A7A', (v) => applyResult(updateCutoutRig(draft, { shadowColorHex: v })))}
                {hexField('Rim tint', cutout.rig.rimTintHex, '#F5D0B5', (v) => applyResult(updateCutoutRig(draft, { rimTintHex: v })))}
                <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '12.5px', marginBottom: '5px' }}>
                  <input type="checkbox" checked={cutout.rig.proceduralFallback}
                    onChange={(e) => applyResult(updateCutoutRig(draft, { proceduralFallback: e.target.checked }))} />
                  <span>Procedural fallback shapes</span>
                </label>
              </section>
            )}

            {faceSection}

            {vector && vector.animatableParts.length > 0 && (
              <section data-testid="edit-asset-vector-parts">
                <div style={sectionTitle}>Animatable parts</div>
                {vector.animatableParts.map((part) => (
                  <div key={part.partId} style={{ marginBottom: '8px' }}>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '4px' }}>
                      <span className="m2m-mono" style={{ fontSize: '11px', minWidth: '110px' }}>{part.partId}</span>
                      <input
                        type="text"
                        aria-label={`Label for ${part.partId}`}
                        style={{ ...inputStyle, width: '150px' }}
                        value={part.label}
                        onChange={(e) => applyResult(updateVectorPart(draft, part.partId, { label: e.target.value }))}
                      />
                    </div>
                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', paddingLeft: '118px' }}>
                      {(['x', 'y', 'scale', 'rotationDeg', 'opacity', 'vectorTrimEnd', 'fill'] as VectorAnimatableChannel[]).map((channel) => {
                        const checked = part.animatableChannels.includes(channel);
                        return (
                          <label key={channel} style={{ display: 'inline-flex', gap: '4px', alignItems: 'center', fontSize: '11.5px' }}>
                            <input
                              type="checkbox"
                              aria-label={`${part.partId} channel ${channel}`}
                              checked={checked}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...part.animatableChannels, channel]
                                  : part.animatableChannels.filter((c) => c !== channel);
                                applyResult(updateVectorPart(draft, part.partId, { animatableChannels: next }));
                              }}
                            />
                            {channel}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </section>
            )}

            {(group || prop3d) && (
              <section data-testid="edit-asset-material">
                <div style={sectionTitle}>Material preset</div>
                <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                  {materialOptions.map((preset) => {
                    const active = (group?.defaultMaterial3d ?? prop3d?.material3d ?? 'pixarSoftClay') === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        data-testid={`edit-asset-material-${preset}`}
                        className={`m2m-btn ${active ? 'm2m-btn-primary' : ''}`}
                        style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
                        onClick={() => applyResult(updatePropMaterial(draft, preset))}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--m2m-text-muted)', marginTop: '5px' }}>
                  {prop3d
                    ? 'Applied at hydration when a film layer does not pin its own material.'
                    : 'Default material for parts that do not pin their own.'}
                </div>
              </section>
            )}

            {prop3d && (
              <section data-testid="edit-asset-preflight-section">
                <div style={sectionTitle}>Pre-Flight</div>
                <button
                  type="button"
                  className="m2m-btn"
                  data-testid="edit-asset-preflight"
                  style={{ fontSize: '12px' }}
                  onClick={() => { void runPropPreflight(); }}
                >
                  Compile parametric script
                </button>
                {preflight.length > 0 && (
                  <ul data-testid="edit-asset-preflight-results" style={{ margin: '6px 0 0', paddingLeft: '18px', fontSize: '12px' }}>
                    {preflight.map((line, i) => <li key={i}>{line}</li>)}
                  </ul>
                )}
              </section>
            )}

            {environment && (
              <>
                <section data-testid="edit-asset-atmosphere">
                  <div style={sectionTitle}>Atmosphere FX</div>
                  {(['rain', 'motes', 'lightShafts', 'portalDisc', 'puddles'] as AtmosphereFxKind[]).map((fx) => {
                    const block = ((environment.inkShortProfile?.atmosphere ?? {}) as Record<string, { enabled?: boolean; opacity?: number } | undefined>)[fx];
                    return (
                      <div key={fx} style={{ display: 'grid', gridTemplateColumns: '150px 1fr 56px', gap: '8px', alignItems: 'center', marginBottom: '5px' }}>
                        <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '12.5px' }}>
                          <input
                            type="checkbox"
                            aria-label={`Atmosphere ${fx}`}
                            checked={Boolean(block?.enabled)}
                            onChange={(e) => {
                              applyResult(updateEnvironmentAtmosphere(draft, fx, { enabled: e.target.checked }));
                              setEnvMessage(`Atmosphere “${fx}” ${e.target.checked ? 'on' : 'off'}.`);
                            }}
                          />
                          <span>{fx}</span>
                        </label>
                        {fx !== 'portalDisc' ? (
                          <input
                            type="range" min={0} max={1} step={0.01}
                            aria-label={`${fx} opacity`}
                            value={block?.opacity ?? 0.35}
                            onChange={(e) => applyResult(updateEnvironmentAtmosphere(draft, fx, { opacity: Number(e.target.value) }))}
                          />
                        ) : (
                          <span style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>seeded disc</span>
                        )}
                        <span className="m2m-mono" style={{ fontSize: '11px' }}>{fx !== 'portalDisc' ? (block?.opacity ?? 0.35).toFixed(2) : ''}</span>
                      </div>
                    );
                  })}
                  {envMessage && <div style={{ fontSize: '11.5px', color: 'var(--m2m-text-secondary)' }} role="status">{envMessage}</div>}
                </section>
                {twoDPreviewDoc && (
                  <section data-testid="edit-asset-env-2d">
                    <div style={sectionTitle}>Environment 2D preview</div>
                    <MiniStageThumbnail doc={twoDPreviewDoc} heightPx={200} />
                  </section>
                )}
              </>
            )}

            {issues.length > 0 && (
              <div data-testid="edit-asset-issues" style={{ fontSize: '12.5px', color: 'var(--m2m-danger-text)' }}>
                <strong>Edit rejected:</strong>
                <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                  {issues.map((issue, i) => <li key={i}>{issue}</li>)}
                </ul>
              </div>
            )}
            {notice && (
              <div data-testid="edit-asset-notice" role="status" style={{ fontSize: '12.5px', color: 'var(--m2m-text-secondary)' }}>
                {notice}
              </div>
            )}
            {!group && draft.kind !== 'char3d' && draft.kind !== 'cutout' && draft.kind !== 'prop3d' && (
              <div style={{ fontSize: '12.5px', color: 'var(--m2m-text-secondary)', lineHeight: 1.55 }}>
                {draft.kind === 'vector'
                  ? 'Vector part labels and animatable channels edit above; the 2D preview (Dark/Light) renders the hydrated layers.'
                  : draft.kind === 'environment'
                    ? 'Environment backdrops preview in the turntable when they carry 3D set parts, and as a 2D still below.'
                    : 'Component slot bindings edit above; use the Dark/Light toggle to preview the component on both grounds.'}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
