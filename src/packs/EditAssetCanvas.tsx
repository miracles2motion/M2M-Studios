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
import { stageLayerSchema, type BeatNode, type MotionDoc } from '../types/motionDoc';
import type { AssetDefinition, Group3dAsset, PackManifest } from '../types/packSchema';
import {
  createPackRegistry,
  hydrateAssetRef,
} from './hydrateAssetRef';
import { brandKitPaletteTokens } from './hydrateDocument';
import {
  replaceAssetInPack,
  updateAccessoryDefault,
  updateColorSlot,
  updateGroup3dPart,
  updatePosePivot,
  updateSurfaceVariantSvg,
  type EditResult,
  type SurfaceVariantChannel,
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
  const [svgDrawer, setSvgDrawer] = useState<{ groupId: string; variant: string; channel: SurfaceVariantChannel } | null>(null);
  const [svgDraft, setSvgDraft] = useState('');

  const group = draft?.kind === 'group3d' ? (draft as Group3dAsset) : null;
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
  }, [draft, pack, assetRef, previewPose, previewPivots, previewVariants, previewAccessories, previewExplode, previewExpression, previewParams, group?.supportsExplode]);

  const palette = useMemo(
    () => (preview ? resolveAccessibleStagePalette(preview.doc, preview.beat) : null),
    [preview],
  );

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
                  Full Character Studio (walk cycle, proportions/hair/outfit sliders) lands in Phase 2 PR 2.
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
                  ? 'Vector part/colour bindings edit here now; the full VectorWorkbench canvas lands in Phase 2 PR 2.'
                  : draft.kind === 'environment'
                    ? 'Environment backdrops preview in the turntable when they carry 3D set parts. The Dark/Light + atmosphere studio lands in Phase 2 PR 2.'
                    : 'Component Dark/Light preview arrives in Phase 2 PR 2; slot bindings above already edit the stored definition.'}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
