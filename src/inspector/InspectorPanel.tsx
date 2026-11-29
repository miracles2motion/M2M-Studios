import React, { useRef, useState } from 'react';
import { Camera, Film, Move, Palette, Upload, Volume2 } from 'lucide-react';
import { ensureCustomFontLoaded, TYPOGRAPHY_ARCHETYPES } from '../fonts/fontRegistry';
import { computeBeatReadTimeFloorSec } from '../ops/lintMotionDoc';
import { BACKGROUND_PRESETS_BY_FAMILY } from '../stage/StageBackgroundRenderer';
import { useStudioStore } from '../store/studioStore';
import {
  aspectRatioSchema,
  backgroundFamilySchema,
  cameraAnglePresetSchema,
  cardWidgetKindSchema,
  layerEntranceSchema,
  renderModeSchema,
  resolutionTierSchema,
  shapeKindSchema,
  soundPackSchema,
  stageMoodSchema,
  transitionPresetSchema,
  type AspectRatio,
  type BackgroundFamily,
  type BackgroundPreset,
  type CameraAnglePreset,
  type CardWidgetKind,
  type FrameRate,
  type LayerEntrance,
  type RenderMode,
  type ResolutionTier,
  type ShapeKind,
  type SoundPack,
  type StageMood,
  type TransitionPreset,
  type TypographyArchetype,
} from '../types/motionDoc';

interface InspectorPanelProps {
  forcedSection?: 'layer' | 'look' | 'camera' | 'format';
}

const CAMERA_PRESET_ANGLES: Record<CameraAnglePreset, { pitchX: number; yawY: number; rollZ: number; zoom: number }> = {
  frontClean: { pitchX: 0, yawY: 0, rollZ: 0, zoom: 1.0 },
  gentleDrift: { pitchX: 5, yawY: -7, rollZ: 0, zoom: 1.02 },
  isometricLeft: { pitchX: 11, yawY: -16, rollZ: 0, zoom: 1.05 },
  isometricRight: { pitchX: 11, yawY: 16, rollZ: 0, zoom: 1.05 },
  heroTiltReveal: { pitchX: 15, yawY: 10, rollZ: -2, zoom: 1.08 },
  dutchEditorial: { pitchX: 6, yawY: -10, rollZ: -4, zoom: 1.04 },
  macroCursorZoom: { pitchX: 8, yawY: -6, rollZ: 0, zoom: 1.18 },
  topDownTabletop: { pitchX: 22, yawY: -8, rollZ: 0, zoom: 1.06 },
  orbitSweep: { pitchX: 9, yawY: 20, rollZ: 0, zoom: 1.04 },
};

export const InspectorPanel: React.FC<InspectorPanelProps> = ({ forcedSection }) => {
  const [tab, setTab] = useState<'layer' | 'look' | 'camera' | 'format'>('layer');
  const activeTab = forcedSection ?? tab;
  const fontFileRef = useRef<HTMLInputElement | null>(null);
  const bgPhotoRef = useRef<HTMLInputElement | null>(null);

  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const selectedLayerId = useStudioStore((s) => s.selectedLayerId);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);
  const updateSelectedLayer = useStudioStore((s) => s.updateSelectedLayer);
  const qaReport = useStudioStore((s) => s.qaReport);

  if (!activeProject) return null;
  const { doc } = activeProject;
  const selectedBeat = doc.beats.find((b) => b.id === selectedBeatId) ?? doc.beats[0];
  const beatIdx = doc.beats.findIndex((b) => b.id === selectedBeat?.id);
  const selectedLayer = selectedBeat?.layers.find((l) => l.id === selectedLayerId) ?? null;
  const readFloor = selectedBeat ? computeBeatReadTimeFloorSec(selectedBeat) : 1.8;

  const updateSelectedBeat = (summary: string, patch: Partial<typeof selectedBeat>) => {
    if (!selectedBeat) return;
    mutateDoc('update_beat', summary, (draft) => ({
      ...draft,
      beats: draft.beats.map((b) => (b.id === selectedBeat.id ? { ...b, ...patch } : b)),
    }));
  };

  const handleUploadCustomFont = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9 -]/g, '') || 'CustomBrandFont';
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      await ensureCustomFontLoaded(cleanName, dataUrl);
      mutateDoc('upload_custom_font', `Loaded custom font "${cleanName}"`, (d) => ({
        ...d,
        brandKit: { ...d.brandKit, customFontName: cleanName, customFontDataUrl: dataUrl },
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleUploadBgPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      mutateDoc('upload_bg_photo', `Uploaded custom background photo "${file.name}"`, (d) => ({
        ...d,
        background: { ...d.background, family: 'photo', preset: 'customPhoto' },
        brandKit: { ...d.brandKit, customBgPhotoDataUrl: dataUrl },
      }));
    };
    reader.readAsDataURL(file);
  };

  const familyPresets =
    BACKGROUND_PRESETS_BY_FAMILY[doc.background.family] ?? BACKGROUND_PRESETS_BY_FAMILY.grid;

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--m2m-bg-surface)' }}>
      {!forcedSection && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: '4px',
            padding: '10px 12px',
            borderBottom: '1px solid var(--m2m-border-subtle)',
          }}
        >
          {[
            { id: 'layer' as const, label: 'Layer', icon: <Move size={13} /> },
            { id: 'look' as const, label: 'Style', icon: <Palette size={13} /> },
            { id: 'camera' as const, label: 'Camera', icon: <Camera size={13} /> },
            { id: 'format' as const, label: 'Format', icon: <Film size={13} /> },
          ].map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  padding: '6px 4px',
                  fontSize: '12px',
                  fontWeight: 600,
                  borderRadius: 'var(--m2m-radius-sm)',
                  border: `1px solid ${active ? 'var(--m2m-border-accent)' : 'transparent'}`,
                  background: active ? 'var(--m2m-accent-soft)' : 'transparent',
                  color: active ? 'var(--m2m-text-primary)' : 'var(--m2m-text-secondary)',
                  cursor: 'pointer',
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      )}

      <div
        className="m2m-scroll"
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        {/* 1. FREEFORM LAYER INSPECTOR */}
        {activeTab === 'layer' && (
          <>
            {!selectedLayer ? (
              <div
                style={{
                  padding: '16px',
                  borderRadius: 'var(--m2m-radius-md)',
                  background: 'var(--m2m-bg-inset)',
                  border: '1px solid var(--m2m-border-subtle)',
                  fontSize: '12.5px',
                  color: 'var(--m2m-text-secondary)',
                  lineHeight: 1.5,
                }}
              >
                <strong>No Layer Selected</strong>
                <div style={{ marginTop: '4px' }}>
                  Click any text, metric, or widget directly on the canvas to inspect or drag it, or use{' '}
                  <strong>+ Add</strong> to drop new elements onto Beat 0{beatIdx + 1}.
                </div>
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="m2m-label" style={{ marginBottom: 0 }}>
                    {selectedLayer.kind.toUpperCase()} · {selectedLayer.name}
                  </span>
                  <span className="m2m-badge m2m-mono">
                    ({Math.round(selectedLayer.x)}%, {Math.round(selectedLayer.y)}%)
                  </span>
                </div>

                {/* Text Layer Controls */}
                {selectedLayer.kind === 'text' && (
                  <>
                    <div>
                      <label className="m2m-label">Text (*accent*, ~underline~, / line break)</label>
                      <textarea
                        className="m2m-textarea"
                        rows={3}
                        value={selectedLayer.text ?? ''}
                        onChange={(e) => updateSelectedLayer('Edited layer text', { text: e.target.value })}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                      <div>
                        <label className="m2m-label">Size ({selectedLayer.fontSizeMu.toFixed(1)}mu)</label>
                        <input
                          type="range"
                          min={1.8}
                          max={14}
                          step={0.2}
                          value={selectedLayer.fontSizeMu}
                          onChange={(e) =>
                            updateSelectedLayer('Adjusted font size', { fontSizeMu: Number(e.target.value) })
                          }
                          style={{ width: '100%' }}
                        />
                      </div>

                      <div>
                        <label className="m2m-label">Align</label>
                        <select
                          className="m2m-select"
                          value={selectedLayer.align}
                          onChange={(e) =>
                            updateSelectedLayer('Changed text alignment', {
                              align: e.target.value as 'left' | 'center' | 'right',
                            })
                          }
                        >
                          <option value="left">Left</option>
                          <option value="center">Center</option>
                          <option value="right">Right</option>
                        </select>
                      </div>

                      <div>
                        <label className="m2m-label">Color</label>
                        <select
                          className="m2m-select"
                          value={selectedLayer.colorTone}
                          onChange={(e) =>
                            updateSelectedLayer('Changed text color tone', {
                              colorTone: e.target.value as 'primary' | 'secondary' | 'accent',
                            })
                          }
                        >
                          <option value="primary">Primary Ink</option>
                          <option value="accent">Brand Accent</option>
                          <option value="secondary">Muted Secondary</option>
                        </select>
                      </div>
                    </div>
                  </>
                )}

                {/* Metric Layer Controls */}
                {selectedLayer.kind === 'metric' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: '8px' }}>
                    <div>
                      <label className="m2m-label">Metric Value</label>
                      <input
                        className="m2m-input m2m-mono"
                        value={selectedLayer.metricValue ?? ''}
                        onChange={(e) => updateSelectedLayer('Edited metric value', { metricValue: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="m2m-label">Metric Label</label>
                      <input
                        className="m2m-input"
                        value={selectedLayer.metricLabel ?? ''}
                        onChange={(e) => updateSelectedLayer('Edited metric label', { metricLabel: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                {/* Widget Layer Controls */}
                {selectedLayer.kind === 'widget' && (
                  <>
                    <div>
                      <label className="m2m-label">Motion Widget Type</label>
                      <select
                        className="m2m-select"
                        value={selectedLayer.widgetKind ?? 'DualRailEasing'}
                        onChange={(e) =>
                          updateSelectedLayer('Switched widget type', {
                            widgetKind: e.target.value as CardWidgetKind,
                            name: e.target.value,
                          })
                        }
                      >
                        {cardWidgetKindSchema.options
                          .filter((k) => k !== 'none')
                          .map((k) => (
                            <option key={k} value={k}>
                              {k}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="m2m-label">Optional Card Header</label>
                      <input
                        className="m2m-input"
                        value={selectedLayer.widgetTitle ?? ''}
                        placeholder="None (clean card)"
                        onChange={(e) =>
                          updateSelectedLayer('Updated widget title', {
                            widgetTitle: e.target.value || undefined,
                          })
                        }
                      />
                    </div>
                  </>
                )}

                {/* Shape Layer Controls */}
                {selectedLayer.kind === 'shape' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <div>
                      <label className="m2m-label">Shape</label>
                      <select
                        className="m2m-select"
                        value={selectedLayer.shapeKind ?? 'pillLine'}
                        onChange={(e) =>
                          updateSelectedLayer('Changed shape kind', { shapeKind: e.target.value as ShapeKind })
                        }
                      >
                        {shapeKindSchema.options.map((sk) => (
                          <option key={sk} value={sk}>
                            {sk}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="m2m-label">Fill Style</label>
                      <select
                        className="m2m-select"
                        value={selectedLayer.fillMode}
                        onChange={(e) =>
                          updateSelectedLayer('Changed shape fill', {
                            fillMode: e.target.value as 'solid' | 'outline' | 'glass',
                          })
                        }
                      >
                        <option value="solid">Solid</option>
                        <option value="outline">Outline</option>
                        <option value="glass">Liquid Glass</option>
                      </select>
                    </div>
                  </div>
                )}

                {/* Freeform Spatial Coordinates (X%, Y%, Z, Width%, Scale, Rotation) */}
                <span className="m2m-label" style={{ marginTop: '4px' }}>
                  FREEFORM POSITION & MOTION
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  {[
                    { key: 'x' as const, label: 'Pos X (%)', min: 0, max: 100, step: 1 },
                    { key: 'y' as const, label: 'Pos Y (%)', min: 0, max: 100, step: 1 },
                    { key: 'widthPct' as const, label: 'Width (%)', min: 12, max: 94, step: 1 },
                    { key: 'scale' as const, label: 'Scale', min: 0.4, max: 2.2, step: 0.05 },
                    { key: 'rotationDeg' as const, label: 'Rotate (°)', min: -45, max: 45, step: 1 },
                    { key: 'z' as const, label: 'Depth Z', min: -120, max: 120, step: 4 },
                  ].map((ctrl) => (
                    <div key={ctrl.key}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                        <span style={{ color: 'var(--m2m-text-secondary)' }}>{ctrl.label}</span>
                        <span className="m2m-mono">{selectedLayer[ctrl.key]}</span>
                      </div>
                      <input
                        type="range"
                        min={ctrl.min}
                        max={ctrl.max}
                        step={ctrl.step}
                        value={selectedLayer[ctrl.key]}
                        onChange={(e) =>
                          updateSelectedLayer(`Adjusted layer ${ctrl.key}`, {
                            [ctrl.key]: Number(e.target.value),
                          })
                        }
                        style={{ width: '100%' }}
                      />
                    </div>
                  ))}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '8px' }}>
                  <div>
                    <label className="m2m-label">Entrance Choreography</label>
                    <select
                      className="m2m-select"
                      value={selectedLayer.entrance}
                      onChange={(e) =>
                        updateSelectedLayer('Changed layer entrance', {
                          entrance: e.target.value as LayerEntrance,
                        })
                      }
                    >
                      {layerEntranceSchema.options.map((en) => (
                        <option key={en} value={en}>
                          {en}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="m2m-label">Delay ({selectedLayer.delaySec.toFixed(2)}s)</label>
                    <input
                      type="range"
                      min={0}
                      max={2.5}
                      step={0.05}
                      value={selectedLayer.delaySec}
                      onChange={(e) =>
                        updateSelectedLayer('Adjusted layer delay', { delaySec: Number(e.target.value) })
                      }
                      style={{ width: '100%', marginTop: '8px' }}
                    />
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {/* 2. STYLE, LIVE FONTS, LIVE GROUNDS & USER BRAND KIT */}
        {activeTab === 'look' && (
          <>
            <span className="m2m-label">TYPOGRAPHY (ALL 6 FAMILIES LIVE)</span>
            <div>
              <select
                className="m2m-select"
                value={doc.typography.archetype}
                onChange={(e) =>
                  mutateDoc('change_typography', `Switched font family to ${e.target.value}`, (d) => ({
                    ...d,
                    typography: { ...d.typography, archetype: e.target.value as TypographyArchetype },
                  }))
                }
              >
                {Object.values(TYPOGRAPHY_ARCHETYPES).map((spec) => (
                  <option key={spec.id} value={spec.id}>
                    {spec.label}
                  </option>
                ))}
              </select>

              <input
                ref={fontFileRef}
                type="file"
                accept=".woff2,.ttf,.otf"
                style={{ display: 'none' }}
                onChange={handleUploadCustomFont}
              />
              <div style={{ display: 'flex', gap: '6px', marginTop: '6px', alignItems: 'center' }}>
                <button
                  type="button"
                  className="m2m-btn"
                  style={{ flex: 1, fontSize: '11.5px' }}
                  onClick={() => fontFileRef.current?.click()}
                >
                  <Upload size={12} />{' '}
                  {doc.brandKit.customFontName
                    ? `Custom: ${doc.brandKit.customFontName}`
                    : 'Upload Custom Font (.woff2/.ttf)'}
                </button>
                {doc.brandKit.customFontName && (
                  <button
                    type="button"
                    className="m2m-btn m2m-btn-ghost"
                    style={{ fontSize: '11px' }}
                    onClick={() =>
                      mutateDoc('clear_custom_font', 'Cleared custom font', (d) => ({
                        ...d,
                        brandKit: { ...d.brandKit, customFontName: '', customFontDataUrl: '' },
                      }))
                    }
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            <span className="m2m-label" style={{ marginTop: '4px' }}>
              STAGE MOOD & LIVE PROCEDURAL GROUND
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <label className="m2m-label">Stage Mood (WCAG AA)</label>
                <select
                  className="m2m-select"
                  value={doc.background.stageMood}
                  onChange={(e) =>
                    mutateDoc('change_stage_mood', `Changed stageMood to ${e.target.value}`, (d) => ({
                      ...d,
                      background: { ...d.background, stageMood: e.target.value as StageMood },
                    }))
                  }
                >
                  {stageMoodSchema.options.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="m2m-label">Ground Family</label>
                <select
                  className="m2m-select"
                  value={doc.background.family}
                  onChange={(e) => {
                    const nextFamily = e.target.value as BackgroundFamily;
                    const firstPreset = BACKGROUND_PRESETS_BY_FAMILY[nextFamily]?.[0]?.id ?? 'swissHairlineGrid';
                    mutateDoc(
                      'change_bg_family',
                      `Switched ground family to ${nextFamily} (${firstPreset})`,
                      (d) => ({
                        ...d,
                        background: { ...d.background, family: nextFamily, preset: firstPreset },
                      })
                    );
                  }}
                >
                  {backgroundFamilySchema.options.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="m2m-label">Ground Preset ({familyPresets.length} in Family)</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                {familyPresets.map((p) => {
                  const active = doc.background.preset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        mutateDoc('change_bg_preset', `Selected ground "${p.label}"`, (d) => ({
                          ...d,
                          background: { ...d.background, preset: p.id as BackgroundPreset },
                        }))
                      }
                      style={{
                        padding: '7px 9px',
                        textAlign: 'left',
                        fontSize: '11.5px',
                        fontWeight: active ? 700 : 500,
                        borderRadius: 'var(--m2m-radius-sm)',
                        border: `1px solid ${active ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'}`,
                        background: active ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-inset)',
                        color: 'var(--m2m-text-primary)',
                        cursor: 'pointer',
                      }}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              {doc.background.family === 'photo' && (
                <>
                  <input
                    ref={bgPhotoRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={handleUploadBgPhoto}
                  />
                  <button
                    type="button"
                    className="m2m-btn"
                    style={{ width: '100%', marginTop: '8px', fontSize: '12px' }}
                    onClick={() => bgPhotoRef.current?.click()}
                  >
                    <Upload size={13} /> Upload Custom Background Photo
                  </button>
                </>
              )}
            </div>

            {/* User Brand Palette & Free M2 Watermark Controls */}
            <span className="m2m-label" style={{ marginTop: '4px' }}>
              YOUR BRAND PALETTE & WATERMARK
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <label className="m2m-label">Primary Accent</label>
                <input
                  type="color"
                  value={doc.brandKit.accent}
                  onChange={(e) =>
                    mutateDoc('change_brand_accent', `Updated brand accent to ${e.target.value}`, (d) => ({
                      ...d,
                      brandKit: { ...d.brandKit, accent: e.target.value },
                    }))
                  }
                  style={{ width: '100%', height: '32px', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                />
              </div>
              <div>
                <label className="m2m-label">Secondary Accent</label>
                <input
                  type="color"
                  value={doc.brandKit.secondary}
                  onChange={(e) =>
                    mutateDoc('change_brand_secondary', `Updated secondary color to ${e.target.value}`, (d) => ({
                      ...d,
                      brandKit: { ...d.brandKit, secondary: e.target.value },
                    }))
                  }
                  style={{ width: '100%', height: '32px', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                />
              </div>
            </div>

            <div
              style={{
                padding: '9px 11px',
                borderRadius: 'var(--m2m-radius-sm)',
                background: 'var(--m2m-bg-inset)',
                border: '1px solid var(--m2m-border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '12px',
              }}
            >
              <div>
                <div style={{ fontWeight: 600 }}>M2 Corner Watermark</div>
                <div style={{ fontSize: '10.5px', color: 'var(--m2m-text-muted)' }}>
                  Included on Free tier · Pro plan unlock ready
                </div>
              </div>
              <select
                className="m2m-select"
                style={{ width: '125px' }}
                value={doc.watermark.position}
                onChange={(e) =>
                  mutateDoc('change_watermark_pos', 'Updated M2 corner watermark position', (d) => ({
                    ...d,
                    watermark: {
                      ...d.watermark,
                      position: e.target.value as 'bottomRight' | 'bottomLeft' | 'topRight',
                    },
                  }))
                }
              >
                <option value="bottomRight">Bottom Right</option>
                <option value="bottomLeft">Bottom Left</option>
                <option value="topRight">Top Right</option>
              </select>
            </div>
          </>
        )}

        {/* 3. CAMERA RIG & BEAT TRANSITIONS */}
        {activeTab === 'camera' && selectedBeat && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="m2m-label" style={{ marginBottom: 0 }}>
                BEAT 0{beatIdx + 1} TIMING & TRANSITION
              </span>
              <span className="m2m-badge m2m-mono">Floor {readFloor.toFixed(1)}s</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: '10px' }}>
              <div>
                <label className="m2m-label">Duration ({selectedBeat.durationSec.toFixed(1)}s)</label>
                <input
                  type="range"
                  min={1.2}
                  max={10.0}
                  step={0.2}
                  value={selectedBeat.durationSec}
                  onChange={(e) =>
                    updateSelectedBeat('Adjusted beat duration', { durationSec: Number(e.target.value) })
                  }
                  style={{ width: '100%', marginTop: '8px' }}
                />
              </div>

              <div>
                <label className="m2m-label">Outgoing Transition (13)</label>
                <select
                  className="m2m-select"
                  value={selectedBeat.transitionOut}
                  onChange={(e) =>
                    updateSelectedBeat('Changed transition preset', {
                      transitionOut: e.target.value as TransitionPreset,
                    })
                  }
                >
                  {transitionPresetSchema.options.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <span className="m2m-label" style={{ marginTop: '4px' }}>
              6-DOF CAMERA RIG ({selectedBeat.camera.preset})
            </span>

            <div>
              <select
                className="m2m-select"
                value={selectedBeat.camera.preset}
                onChange={(e) => {
                  const preset = e.target.value as CameraAnglePreset;
                  const coords = CAMERA_PRESET_ANGLES[preset];
                  updateSelectedBeat(`Applied camera preset ${preset}`, {
                    camera: { ...selectedBeat.camera, preset, ...coords },
                  });
                }}
              >
                {cameraAnglePresetSchema.options.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {[
              { key: 'pitchX' as const, label: 'Pitch X (Tilt)', min: -28, max: 28, step: 1, unit: '°' },
              { key: 'yawY' as const, label: 'Yaw Y (Orbit)', min: -28, max: 28, step: 1, unit: '°' },
              { key: 'rollZ' as const, label: 'Dutch Roll Z', min: -5, max: 5, step: 0.5, unit: '°' },
              { key: 'zoom' as const, label: 'Focal Zoom', min: 0.8, max: 1.4, step: 0.02, unit: '×' },
            ].map((ctrl) => (
              <div key={ctrl.key}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--m2m-text-secondary)' }}>{ctrl.label}</span>
                  <span className="m2m-mono">
                    {selectedBeat.camera[ctrl.key]}
                    {ctrl.unit}
                  </span>
                </div>
                <input
                  type="range"
                  min={ctrl.min}
                  max={ctrl.max}
                  step={ctrl.step}
                  value={selectedBeat.camera[ctrl.key]}
                  onChange={(e) =>
                    updateSelectedBeat(`Adjusted camera ${ctrl.key}`, {
                      camera: { ...selectedBeat.camera, [ctrl.key]: Number(e.target.value) },
                    })
                  }
                  style={{ width: '100%' }}
                />
              </div>
            ))}
          </>
        )}

        {/* 4. FORMAT, RENDER MODE, AUDIO & QA REPORT */}
        {activeTab === 'format' && (
          <>
            <span className="m2m-label">PROJECT FORMAT & RENDER SPECTRUM</span>

            <div>
              <label className="m2m-label">Film Title</label>
              <input
                className="m2m-input"
                value={doc.title}
                onChange={(e) =>
                  mutateDoc('rename_project', `Renamed film to "${e.target.value}"`, (d) => ({
                    ...d,
                    title: e.target.value || 'Untitled Motion Film',
                  }))
                }
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <label className="m2m-label">Render Mode</label>
                <select
                  className="m2m-select"
                  value={doc.renderMode}
                  onChange={(e) =>
                    mutateDoc('change_render_mode', `Switched renderMode to ${e.target.value}`, (d) => ({
                      ...d,
                      renderMode: e.target.value as RenderMode,
                    }))
                  }
                >
                  {renderModeSchema.options.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="m2m-label">Stop-Motion Posterize</label>
                <select
                  className="m2m-select"
                  value={doc.format.posterizeFps}
                  onChange={(e) =>
                    mutateDoc('change_posterize', `Set posterizeFps to ${e.target.value}`, (d) => ({
                      ...d,
                      format: { ...d.format, posterizeFps: Number(e.target.value) as 0 | 8 | 12 },
                    }))
                  }
                >
                  <option value={0}>Smooth (Native FPS)</option>
                  <option value={12}>12 poses/sec (On Twos)</option>
                  <option value={8}>8 poses/sec (Hand-Crafted)</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
              <div>
                <label className="m2m-label">Aspect</label>
                <select
                  className="m2m-select"
                  value={doc.format.aspectRatio}
                  onChange={(e) =>
                    mutateDoc('change_aspect', `Switched aspect ratio to ${e.target.value}`, (d) => ({
                      ...d,
                      format: { ...d.format, aspectRatio: e.target.value as AspectRatio },
                    }))
                  }
                >
                  {aspectRatioSchema.options.map((ar) => (
                    <option key={ar} value={ar}>
                      {ar}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="m2m-label">Resolution</label>
                <select
                  className="m2m-select"
                  value={doc.format.resolutionTier}
                  onChange={(e) =>
                    mutateDoc('change_resolution', `Switched resolution to ${e.target.value}`, (d) => ({
                      ...d,
                      format: { ...d.format, resolutionTier: e.target.value as ResolutionTier },
                    }))
                  }
                >
                  {resolutionTierSchema.options.map((rt) => (
                    <option key={rt} value={rt}>
                      {rt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="m2m-label">FPS</label>
                <select
                  className="m2m-select"
                  value={doc.format.fps}
                  onChange={(e) =>
                    mutateDoc('change_fps', `Switched FPS to ${e.target.value}`, (d) => ({
                      ...d,
                      format: { ...d.format, fps: Number(e.target.value) as FrameRate },
                    }))
                  }
                >
                  {[24, 30, 60].map((f) => (
                    <option key={f} value={f}>
                      {f} fps
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label className="m2m-label">
                  <Volume2 size={11} style={{ verticalAlign: 'middle' }} /> Sound Pack
                </label>
                <select
                  className="m2m-select"
                  value={doc.audio.soundPack}
                  onChange={(e) =>
                    mutateDoc('change_sound_pack', `Changed sound pack to ${e.target.value}`, (d) => ({
                      ...d,
                      audio: { ...d.audio, soundPack: e.target.value as SoundPack },
                    }))
                  }
                >
                  {soundPackSchema.options.map((sp) => (
                    <option key={sp} value={sp}>
                      {sp}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="m2m-label">Tempo BPM</label>
                <select
                  className="m2m-select"
                  value={doc.audio.bpm}
                  onChange={(e) =>
                    mutateDoc('change_bpm', `Changed tempo to ${e.target.value} BPM`, (d) => ({
                      ...d,
                      audio: { ...d.audio, bpm: Number(e.target.value) as 97 | 110 | 120 | 128 },
                    }))
                  }
                >
                  {[97, 110, 120, 128].map((b) => (
                    <option key={b} value={b}>
                      {b} BPM
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {qaReport && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--m2m-radius-md)',
                  background: 'var(--m2m-bg-inset)',
                  border: '1px solid var(--m2m-border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="m2m-label" style={{ marginBottom: 0 }}>
                    STAGE WCAG & QA LINTER
                  </span>
                  <span
                    className="m2m-mono"
                    style={{
                      fontSize: '12px',
                      fontWeight: 700,
                      color: qaReport.score >= 90 ? 'var(--m2m-ok)' : 'var(--m2m-warn)',
                    }}
                  >
                    {qaReport.score}/100
                  </span>
                </div>
                {qaReport.checks.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      fontSize: '11px',
                      color:
                        c.severity === 'pass'
                          ? 'var(--m2m-text-secondary)'
                          : c.severity === 'warn'
                          ? 'var(--m2m-warn)'
                          : 'var(--m2m-danger)',
                    }}
                  >
                    • {c.message}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
