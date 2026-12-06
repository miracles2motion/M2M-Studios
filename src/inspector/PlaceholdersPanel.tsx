import React, { useMemo, useRef, useState } from 'react';
import { Image as ImageIcon, Link2, RotateCcw, Upload, Video } from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import { inferMediaKindFromUrl, isValidMediaUrl, probeMediaUrlCors } from '../media/mediaUrlLoader';
import { loadMediaFileForStudio } from '../media/mediaFileLoader';
import { parseAssetLibrary, registerAsset, type ProjectAssetRecord } from '../assets/projectAssetLibrary';
import { resolveMediaAspectRatio, resolveMediaClipCss } from '../stage/mediaShapeUtils';
import { MediaSlotControls } from './MediaSlotControls';
import type { MotionDoc, StageLayer } from '../types/motionDoc';

export interface PlaceholderSlot {
  layerId: string;
  beatId: string | null;
  beatLabel: string;
  label: string;
  layer: StageLayer;
  isFilled: boolean;
}

export function collectPlaceholderSlots(doc: MotionDoc): PlaceholderSlot[] {
  const slots: PlaceholderSlot[] = [];
  doc.beats.forEach((beat, idx) => {
    for (const layer of beat.layers) {
      if (layer.kind === 'media') {
        slots.push({
          layerId: layer.id,
          beatId: beat.id,
          beatLabel: `Beat ${idx + 1}`,
          label: layer.placeholderLabel || layer.name || 'Media Slot',
          layer,
          isFilled: Boolean(layer.mediaUrl && layer.mediaKind !== 'placeholder'),
        });
      }
    }
  });
  for (const gLayer of doc.globalLayers ?? []) {
    if (gLayer.kind === 'media') {
      slots.push({
        layerId: gLayer.id,
        beatId: null,
        beatLabel: 'Global',
        label: gLayer.placeholderLabel || gLayer.name || 'Global Media Slot',
        layer: gLayer,
        isFilled: Boolean(gLayer.mediaUrl && gLayer.mediaKind !== 'placeholder'),
      });
    }
  }
  return slots;
}

export function getAssetPrimaryUrl(asset: ProjectAssetRecord): string {
  const currentVer = asset.versions.find((v) => v.version === asset.currentVersion);
  if (currentVer && asset.dataUrls[currentVer.fingerprint]) {
    return asset.dataUrls[currentVer.fingerprint];
  }
  return Object.values(asset.dataUrls)[0] ?? '';
}

export const PlaceholdersPanel: React.FC = () => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedLayerId = useStudioStore((s) => s.selectedLayerId);
  const selectLayer = useStudioStore((s) => s.selectLayer);
  const selectBeat = useStudioStore((s) => s.selectBeat);
  const patchLayerById = useStudioStore((s) => s.patchLayerById);
  const setProjectAssetLibrary = useStudioStore((s) => s.setProjectAssetLibrary);
  const addLayerToSelectedBeat = useStudioStore((s) => s.addLayerToSelectedBeat);

  const [urlDrafts, setUrlDrafts] = useState<Record<string, string>>({});
  const [corsStatus, setCorsStatus] = useState<Record<string, 'ok' | 'cors-blocked' | 'error'>>({});
  const [slotErrors, setSlotErrors] = useState<Record<string, string>>({});
  const fileInputsRef = useRef<Record<string, HTMLInputElement | null>>({});

  const slots = useMemo(() => (activeProject ? collectPlaceholderSlots(activeProject.doc) : []), [activeProject]);
  const library = useMemo(
    () => (activeProject ? parseAssetLibrary(activeProject.assetLibrary) : { version: 1, assets: [] }),
    [activeProject],
  );
  const imageAssets = useMemo(
    () => library.assets.filter((a) => a.kind === 'image' && a.status === 'active' && Boolean(getAssetPrimaryUrl(a))),
    [library],
  );

  if (!activeProject) return null;

  const patchSlot = (slot: PlaceholderSlot, patch: Partial<StageLayer>) => {
    if (slot.beatId) selectBeat(slot.beatId);
    selectLayer(slot.layerId, { preserveTab: true });
    patchLayerById(slot.beatId, slot.layerId, 'Updated placeholder media', patch);
  };

  const handleFileUpload = async (slot: PlaceholderSlot, file: File) => {
    setSlotErrors((prev) => ({ ...prev, [slot.layerId]: '' }));
    try {
      const loaded = await loadMediaFileForStudio(file);
      patchSlot(slot, {
        mediaKind: loaded.kind,
        mediaUrl: loaded.url,
        name: loaded.name.slice(0, 32),
      });
      if (!loaded.isObjectUrl && loaded.kind !== 'video') {
        const latestProj = useStudioStore.getState().activeProject;
        const latestLib = parseAssetLibrary(latestProj?.assetLibrary);
        const reg = registerAsset(latestLib, {
          kind: 'image',
          name: loaded.name,
          dataUrl: loaded.url,
          at: new Date().toISOString(),
          note: 'Uploaded from Slots',
        });
        setProjectAssetLibrary(reg.library);
      }
      setCorsStatus((prev) => ({ ...prev, [slot.layerId]: 'ok' }));
    } catch (err) {
      setSlotErrors((prev) => ({
        ...prev,
        [slot.layerId]: err instanceof Error ? err.message : 'Failed to load media file on this device.',
      }));
    }
  };

  const handleApplyUrl = async (slot: PlaceholderSlot) => {
    const raw = (urlDrafts[slot.layerId] ?? '').trim();
    if (!isValidMediaUrl(raw)) return;
    const kind = inferMediaKindFromUrl(raw);
    patchSlot(slot, { mediaKind: kind, mediaUrl: raw });
    const status = await probeMediaUrlCors(raw);
    setCorsStatus((prev) => ({ ...prev, [slot.layerId]: status }));
  };

  return (
    <div style={{ padding: '10px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
        <strong style={{ fontSize: '12px' }}>Placeholders ({slots.length})</strong>
        <button
          type="button"
          className="m2m-btn m2m-btn-primary"
          style={{ fontSize: '11px', padding: '4px 8px' }}
          onClick={() =>
            addLayerToSelectedBeat({
              kind: 'media',
              name: 'Media Placeholder',
              mediaKind: 'placeholder',
              placeholderLabel: `Media ${slots.length + 1}`,
              mediaShape: 'rounded',
              mediaCornerRadius: 18,
              mediaFit: 'cover',
              x: 50,
              y: 50,
              widthPct: 48,
            })
          }
        >
          + Add Slot
        </button>
      </div>

      {slots.length === 0 ? (
        <div
          style={{
            padding: '14px',
            borderRadius: 'var(--m2m-radius-md)',
            border: '1px dashed var(--m2m-border-strong)',
            color: 'var(--m2m-text-secondary)',
            fontSize: '11.5px',
            lineHeight: 1.45,
          }}
        >
          No media placeholders in this film yet. Click <strong>+ Add Slot</strong> to create a shaped image/GIF/video placeholder, or ask AI Director to leave media slots for you to fill.
        </div>
      ) : (
        slots.map((slot) => {
          const isSelected = selectedLayerId === slot.layerId;
          const cors = corsStatus[slot.layerId];
          return (
            <div
              key={slot.layerId}
              className="m2m-card"
              onClick={() => {
                if (slot.beatId) selectBeat(slot.beatId);
                selectLayer(slot.layerId, { preserveTab: true });
              }}
              style={{
                padding: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                cursor: 'pointer',
                border: `1px solid ${isSelected ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'}`,
                background: isSelected ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-surface)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {slot.label}
                </span>
                <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
                  {slot.beatLabel} · {slot.layer.mediaShape ?? 'rounded'}
                </span>
              </div>

              <div
                style={{
                  minHeight: '88px',
                  padding: '4px',
                  borderRadius: '8px',
                  background: 'var(--m2m-bg-inset)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <div
                  style={{
                    height: '80px',
                    maxWidth: '100%',
                    aspectRatio: String(
                      resolveMediaAspectRatio(
                        slot.layer.mediaAspectRatio,
                        slot.layer.mediaShape ?? 'rounded',
                        slot.layer.heightScale ?? 1,
                      ),
                    ),
                    borderRadius: resolveMediaClipCss(slot.layer.mediaShape ?? 'rounded', slot.layer.mediaCornerRadius ?? 16, slot.layer.mediaClipPathData).borderRadius ?? '8px',
                    clipPath: resolveMediaClipCss(slot.layer.mediaShape ?? 'rounded', slot.layer.mediaCornerRadius ?? 16, slot.layer.mediaClipPathData).clipPath,
                    overflow: 'hidden',
                    border: slot.isFilled ? '1px solid var(--m2m-border-subtle)' : '1px dashed var(--m2m-border-accent)',
                    background: 'var(--m2m-bg-panel)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {slot.isFilled && slot.layer.mediaUrl ? (
                    slot.layer.mediaKind === 'video' ? (
                      <video
                        src={slot.layer.mediaUrl}
                        muted
                        playsInline
                        draggable={false}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: slot.layer.mediaFit ?? 'cover',
                          objectPosition: `${50 + (slot.layer.mediaOffsetX ?? 0)}% ${50 + (slot.layer.mediaOffsetY ?? 0)}%`,
                          transform: (slot.layer.mediaZoom ?? 1) !== 1 ? `scale(${slot.layer.mediaZoom ?? 1})` : undefined,
                        }}
                      />
                    ) : (
                      <img
                        src={slot.layer.mediaUrl}
                        alt={slot.label}
                        draggable={false}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: slot.layer.mediaFit ?? 'cover',
                          objectPosition: `${50 + (slot.layer.mediaOffsetX ?? 0)}% ${50 + (slot.layer.mediaOffsetY ?? 0)}%`,
                          transform: (slot.layer.mediaZoom ?? 1) !== 1 ? `scale(${slot.layer.mediaZoom ?? 1})` : undefined,
                        }}
                      />
                    )
                  ) : (
                    <span style={{ fontSize: '10.5px', color: 'var(--m2m-text-secondary)', display: 'flex', alignItems: 'center', gap: '4px', padding: '0 6px', textAlign: 'center' }}>
                      {slot.layer.mediaKind === 'video' ? <Video size={13} /> : <ImageIcon size={13} />}
                      Empty {slot.layer.mediaShape ?? 'rounded'}
                    </span>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  ref={(el) => { fileInputsRef.current[slot.layerId] = el; }}
                  type="file"
                  accept="image/*,video/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFileUpload(slot, file);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  className="m2m-btn"
                  style={{ flex: 1, fontSize: '11px', padding: '5px 8px' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputsRef.current[slot.layerId]?.click();
                  }}
                >
                  <Upload size={12} /> Upload Media
                </button>
                {slot.isFilled && (
                  <button
                    type="button"
                    className="m2m-btn"
                    style={{ fontSize: '11px', padding: '5px 8px' }}
                    title="Reset to empty placeholder"
                    onClick={(e) => {
                      e.stopPropagation();
                      patchSlot(slot, { mediaKind: 'placeholder', mediaUrl: undefined });
                    }}
                  >
                    <RotateCcw size={12} />
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', gap: '5px' }} onClick={(e) => e.stopPropagation()}>
                <input
                  type="url"
                  className="m2m-input"
                  placeholder="Paste image / GIF / video URL..."
                  value={urlDrafts[slot.layerId] ?? (slot.layer.mediaUrl && !slot.layer.mediaUrl.startsWith('data:') ? slot.layer.mediaUrl : '')}
                  onChange={(e) => setUrlDrafts((prev) => ({ ...prev, [slot.layerId]: e.target.value }))}
                  onKeyDown={(e) => { if (e.key === 'Enter') void handleApplyUrl(slot); }}
                  style={{ flex: 1, fontSize: '11px', padding: '4px 7px' }}
                />
                <button
                  type="button"
                  className="m2m-btn"
                  style={{ fontSize: '11px', padding: '4px 8px' }}
                  title="Load from URL"
                  onClick={() => void handleApplyUrl(slot)}
                >
                  <Link2 size={12} /> Load
                </button>
              </div>

              {slotErrors[slot.layerId] && (
                <div style={{ fontSize: '10.5px', color: 'var(--m2m-danger)' }}>
                  {slotErrors[slot.layerId]}
                </div>
              )}

              {cors === 'cors-blocked' && (
                <div style={{ fontSize: '10.5px', color: 'var(--m2m-warn)' }}>
                  CORS-blocked for MP4 export (preview works; configure Cloudflare proxy or upload file to export).
                </div>
              )}

              {imageAssets.length > 0 && (
                <select
                  className="m2m-input"
                  value=""
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const asset = imageAssets.find((a) => a.id === e.target.value);
                    const assetUrl = asset ? getAssetPrimaryUrl(asset) : '';
                    if (assetUrl) {
                      patchSlot(slot, { mediaKind: inferMediaKindFromUrl(assetUrl), mediaUrl: assetUrl });
                    }
                  }}
                  style={{ fontSize: '11px', padding: '4px 6px' }}
                >
                  <option value="">Pick from Project Assets...</option>
                  {imageAssets.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              )}

              <MediaSlotControls
                layer={slot.layer}
                compact
                onPatch={(patch) => patchSlot(slot, patch)}
              />
            </div>
          );
        })
      )}
    </div>
  );
};
