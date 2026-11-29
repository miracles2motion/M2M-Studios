import React, { useState } from 'react';
import { Camera, Film, Palette, Sliders, Volume2 } from 'lucide-react';
import { computeBeatReadTimeFloorSec } from '../ops/lintMotionDoc';
import { useStudioStore } from '../store/studioStore';
import {
  aspectRatioSchema,
  backgroundFamilySchema,
  backgroundPresetSchema,
  beatLayoutSchema,
  beatRoleSchema,
  cameraAnglePresetSchema,
  cardWidgetKindSchema,
  renderModeSchema,
  resolutionTierSchema,
  soundPackSchema,
  stageMoodSchema,
  transitionPresetSchema,
  typographyArchetypeSchema,
  type AspectRatio,
  type BackgroundFamily,
  type BackgroundPreset,
  type BeatLayout,
  type BeatRole,
  type CameraAnglePreset,
  type CardWidgetKind,
  type FrameRate,
  type RenderMode,
  type ResolutionTier,
  type SoundPack,
  type StageMood,
  type TransitionPreset,
  type TypographyArchetype,
} from '../types/motionDoc';

interface InspectorPanelProps {
  forcedSection?: 'beat' | 'look' | 'camera';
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
  const [tab, setTab] = useState<'beat' | 'look' | 'camera' | 'format'>('beat');
  const activeTab = forcedSection ?? tab;

  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);
  const qaReport = useStudioStore((s) => s.qaReport);

  if (!activeProject) return null;
  const { doc } = activeProject;
  const selectedBeat = doc.beats.find((b) => b.id === selectedBeatId) ?? doc.beats[0];
  const beatIdx = doc.beats.findIndex((b) => b.id === selectedBeat?.id);
  const readFloor = selectedBeat ? computeBeatReadTimeFloorSec(selectedBeat) : 2.0;

  const updateSelectedBeat = (summary: string, patch: Partial<typeof selectedBeat>) => {
    if (!selectedBeat) return;
    mutateDoc('update_beat', summary, (draft) => ({
      ...draft,
      beats: draft.beats.map((b) => (b.id === selectedBeat.id ? { ...b, ...patch } : b)),
    }));
  };

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--m2m-bg-surface)' }}>
      {/* Inspector Sub-Tabs (hidden when mobile forces a dedicated tab) */}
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
            { id: 'beat' as const, label: 'Beat', icon: <Sliders size={13} /> },
            { id: 'camera' as const, label: 'Camera', icon: <Camera size={13} /> },
            { id: 'look' as const, label: 'Look', icon: <Palette size={13} /> },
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
                  border: `1px solid ${active ? 'var(--m2m-accent)' : 'transparent'}`,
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
        {/* 1. BEAT INSPECTOR */}
        {activeTab === 'beat' && selectedBeat && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="m2m-label">BEAT 0{beatIdx + 1} COPY & WIDGET</span>
              <span className="m2m-badge m2m-mono">Floor {readFloor.toFixed(1)}s</span>
            </div>

            <div>
              <label className="m2m-label">Headline (*accent*, ~underline~, / line break)</label>
              <textarea
                className="m2m-textarea"
                rows={3}
                value={selectedBeat.headline}
                onChange={(e) => updateSelectedBeat('Edited beat headline', { headline: e.target.value })}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label className="m2m-label">Narrative Role</label>
                <select
                  className="m2m-select"
                  value={selectedBeat.role}
                  onChange={(e) => updateSelectedBeat('Changed beat role', { role: e.target.value as BeatRole })}
                >
                  {beatRoleSchema.options.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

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
                  style={{ width: '100%', accentColor: 'var(--m2m-accent)', marginTop: '8px' }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label className="m2m-label">Callout Pill</label>
                <input
                  className="m2m-input"
                  value={selectedBeat.calloutPill ?? ''}
                  placeholder="Optional pill..."
                  onChange={(e) =>
                    updateSelectedBeat('Edited callout pill', {
                      calloutPill: e.target.value ? e.target.value : undefined,
                    })
                  }
                />
              </div>
              <div>
                <label className="m2m-label">Beat Layout</label>
                <select
                  className="m2m-select"
                  value={selectedBeat.layout}
                  onChange={(e) => updateSelectedBeat('Changed beat layout', { layout: e.target.value as BeatLayout })}
                >
                  {beatLayoutSchema.options.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="m2m-label">Motion Card Widget (20 Archetypes)</label>
              <select
                className="m2m-select"
                value={selectedBeat.cardWidget}
                onChange={(e) =>
                  updateSelectedBeat('Changed motion card widget', { cardWidget: e.target.value as CardWidgetKind })
                }
              >
                {cardWidgetKindSchema.options.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label className="m2m-label">Outgoing Transition</label>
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

              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '12px',
                    padding: '8px 10px',
                    borderRadius: 'var(--m2m-radius-sm)',
                    border: '1px solid var(--m2m-border-subtle)',
                    background: 'var(--m2m-bg-inset)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={selectedBeat.isHero}
                    onChange={(e) => updateSelectedBeat('Toggled Hero Beat', { isHero: e.target.checked })}
                  />
                  <span>Hero Scale + Text3D</span>
                </label>
              </div>
            </div>
          </>
        )}

        {/* 2. CAMERA RIG INSPECTOR */}
        {activeTab === 'camera' && selectedBeat && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="m2m-label">6-DOF CAMERA RIG (BEAT 0{beatIdx + 1})</span>
              <span className="m2m-badge m2m-mono">{selectedBeat.camera.preset}</span>
            </div>

            <div>
              <label className="m2m-label">Camera Angle Preset</label>
              <select
                className="m2m-select"
                value={selectedBeat.camera.preset}
                onChange={(e) => {
                  const preset = e.target.value as CameraAnglePreset;
                  const coords = CAMERA_PRESET_ANGLES[preset];
                  updateSelectedBeat(`Applied camera preset ${preset}`, {
                    camera: {
                      ...selectedBeat.camera,
                      preset,
                      ...coords,
                    },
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
              { key: 'dof' as const, label: 'Depth of Field', min: 0, max: 1, step: 0.05, unit: '' },
            ].map((ctrl) => (
              <div key={ctrl.key}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--m2m-text-secondary)' }}>{ctrl.label}</span>
                  <span className="m2m-mono" style={{ color: 'var(--m2m-text-primary)' }}>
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
                  style={{ width: '100%', accentColor: 'var(--m2m-accent)' }}
                />
              </div>
            ))}
          </>
        )}

        {/* 3. LOOK, GROUND & TYPOGRAPHY INSPECTOR */}
        {activeTab === 'look' && (
          <>
            <span className="m2m-label">RENDER SPECTRUM & STAGE GROUND</span>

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

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label className="m2m-label">Stage Mood</label>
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
                  onChange={(e) =>
                    mutateDoc('change_bg_family', `Changed background family to ${e.target.value}`, (d) => ({
                      ...d,
                      background: { ...d.background, family: e.target.value as BackgroundFamily },
                    }))
                  }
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
              <label className="m2m-label">Background Preset</label>
              <select
                className="m2m-select"
                value={doc.background.preset}
                onChange={(e) =>
                  mutateDoc('change_bg_preset', `Changed background preset to ${e.target.value}`, (d) => ({
                    ...d,
                    background: { ...d.background, preset: e.target.value as BackgroundPreset },
                  }))
                }
              >
                {backgroundPresetSchema.options.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="m2m-label">Typography Archetype</label>
              <select
                className="m2m-select"
                value={doc.typography.archetype}
                onChange={(e) =>
                  mutateDoc('change_typography', `Changed typography to ${e.target.value}`, (d) => ({
                    ...d,
                    typography: { ...d.typography, archetype: e.target.value as TypographyArchetype },
                  }))
                }
              >
                {typographyArchetypeSchema.options.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '12px',
                padding: '9px 10px',
                borderRadius: 'var(--m2m-radius-sm)',
                border: '1px solid var(--m2m-border-subtle)',
                background: 'var(--m2m-bg-inset)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={doc.background.textZoneClearMask}
                onChange={(e) =>
                  mutateDoc('toggle_clear_mask', 'Toggled Text-Zone Auto-Clearance Mask', (d) => ({
                    ...d,
                    background: { ...d.background, textZoneClearMask: e.target.checked },
                  }))
                }
              />
              <span>Text-Zone Auto-Clearance Mask (Anti-Slop Law)</span>
            </label>
          </>
        )}

        {/* 4. FORMAT, AUDIO & QA REPORT */}
        {activeTab === 'format' && (
          <>
            <span className="m2m-label">VIDEO ASPECT, RESOLUTION & SOUND</span>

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
                    ANTI-SLOP QA LINTER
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
