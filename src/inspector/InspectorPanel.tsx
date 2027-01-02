import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Camera,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Palette,
  Play,
  SlidersHorizontal,
  Trash2,
  Unlock,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import { auditionLayerSoundCue } from '../audio/liveStudioAudioPlayer';
import { MotionSystemsSection } from './MotionSystemsSection';
import { AdvancedEngineSection } from './AdvancedEngineSection';
import { formatTraceV2Error } from './traceErrorFormat';
import { MediaSlotControls } from './MediaSlotControls';
import { ensureCustomFontLoaded, TYPOGRAPHY_ARCHETYPES, resolveStageFontStack } from '../fonts/fontRegistry';
import { FONT_AXIS_BOUNDS, fontAxisSupport, resolveFontAxes } from '../fonts/fontAxes';
import { computeBeatReadTimeFloorSec } from '../ops/lintMotionDoc';
import { compileParametric, parametricCompileEpoch, parametricCompileState, peekParametric, subscribeParametricCompile, type CompiledParametric } from '../parametric/sceneBridge';
import { BACKGROUND_PRESETS_BY_FAMILY } from '../stage/StageBackgroundRenderer';
import { resolveAccessibleStagePalette } from '../stage/stageContrast';
import { layerAuthoringBounds } from '../types/layerBounds';
import { getDefaultWidgetData, WIDGET_FIELD_CONFIG } from '../stage/widgets/MotionWidgets';
import { decomposeWidgetToLayers } from '../stage/widgets/widgetDecompose';
import { useStudioStore } from '../store/studioStore';
import { HexColorField } from '../shell/HexColorField';
import {
  backgroundFamilySchema,
  beatRoleSchema,
  cameraAnglePresetSchema,
  cameraMoveSchema,
  cardWidgetKindSchema,
  DEFAULT_ATTENUATION_COLOR,
  DEFAULT_FACE_DECAL_BACKGROUND_COLOR,
  DEFAULT_FACE_DECAL_COLOR,
  DEFAULT_PATTERN_PRIMARY_COLOR,
  DEFAULT_PATTERN_SECONDARY_COLOR,
  DEFAULT_VOXEL_PARTICLE_PALETTE,
  layerEasingSchema,
  layerEntranceSchema,
  layerExitSchema,
  layerLoopMotionSchema,
  layerSoundCueSchema,
  lightingRigSchema,
  effectiveBackgroundPreset,
  isSolidBackground,
  renderModeSchema,
  material3dPresetSchema,
  proceduralSurfacePatternSchema,
  primitive3dFaceSchema,
  primitive3dIconSlugSchema,
  primitive3dShapeSchema,
  resolvePixelDimensions,
  resolutionTierSchema,
  shapeKindSchema,
  stageMoodSchema,
  transitionPresetSchema,
  vectorPrimitiveSchema,
  type BackgroundFamily,
  type BackgroundPreset,
  type BeatRole,
  type Primitive3DFaceDecal,
  type CameraAnglePreset,
  type CardWidgetKind,
  type FrameRate,
  type LayerEasing,
  type LayerEntrance,
  type LayerExit,
  type LayerLoopMotion,
  type LayerSoundCue,
  type VectorPrimitive,
  type LightingRig,
  type RenderMode,
  type ResolutionTier,
  type ShapeKind,
  type StageLayer,
  type StageMood,
  type TransitionPreset,
  type TypographyArchetype,
} from '../types/motionDoc';
import { AudioStudioSection } from './AudioStudioSection';
import { VectorInspector, VectorPathField, VectorViewBoxField } from '../vector/VectorInspector';
import { Rig2dLayerSection } from './Rig2dLayerSection';
import { traceLogoDataUrl, type LogoTraceResult } from '../vector/logoDnaEngine';
import { applyStudioEdit } from '../ai/studioEdits';
import { readGlbMetadata } from '../ai/glbMetadata';
import { getSharedTraceClient, rasterFromDataUrl } from '../vector/traceV2/traceClient';
import { rasterizeTraceLayers } from '../vector/traceV2/rasterize';
import type { RasterImage, TraceImageToVectorsOptions, TraceLayerPayload, VectorTraceResult } from '../vector/traceV2/types';
import { addLineNodeAfter, closeVectorPath, convertVectorNodeType, countVectorAnchors, deleteVectorNode, listVectorNodes, moveVectorHandle, moveVectorNode, openVectorPath, reverseVectorPath, simplifyVectorPath } from '../vector/pathEditing';

interface DraftNumberInputProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  ariaLabel: string;
  onCommit: (value: number) => void;
}

/** Lets a number field be temporarily empty while editing, then validates once
 * the user blurs or presses Enter. This prevents controlled forms from snapping
 * an empty draft to 0/minimum before a replacement value can be typed. */
export const DraftNumberInput: React.FC<DraftNumberInputProps> = ({ value, min, max, step, ariaLabel, onCommit }) => {
  const [draft, setDraft] = useState(String(value));
  const cancelNextBlur = useRef(false);
  useEffect(() => setDraft(String(value)), [value]);

  const commit = () => {
    if (cancelNextBlur.current) { cancelNextBlur.current = false; setDraft(String(value)); return; }
    if (draft.trim() === '') { setDraft(String(value)); return; }
    const parsed = Number(draft);
    if (!Number.isFinite(parsed)) { setDraft(String(value)); return; }
    const bounded = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, parsed));
    setDraft(String(bounded));
    if (bounded !== value) onCommit(bounded);
  };

  return <input className="m2m-input" type="number" inputMode="decimal" value={draft} min={min} max={max} step={step}
    aria-label={ariaLabel} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } else if (e.key === 'Escape') { e.stopPropagation(); cancelNextBlur.current = true; setDraft(String(value)); e.currentTarget.blur(); } }} />;
};

interface DecalTextInputProps {
  value: string;
  onCommit: (value: string) => void;
}

const DecalTextInput: React.FC<DecalTextInputProps> = ({ value, onCommit }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return <input className="m2m-input" aria-label="Decal text" maxLength={40} value={draft} placeholder="Text on this face"
    onChange={(e) => setDraft(e.target.value)} onBlur={() => draft.trim() ? onCommit(draft.trim()) : setDraft(value)} />;
};

interface InspectorPanelProps {
  forcedSection?: 'properties' | 'look' | 'camera' | 'format';
  proMode?: boolean;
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

/**
 * GLB Scene Graph Tree (Macro 3D Phase 3.2): parses the uploaded model and
 * lists its REAL node names + embedded animation clips. Each node can spawn a
 * glbNodeOverride or be bound as the beat camera look-at/focus target; each
 * clip name toggles glbClipName. Never guesses names (readGlbMetadata).
 */
const SURFACE_PATTERN_KINDS = proceduralSurfacePatternSchema.shape.kind.options;

const GlbSceneTree: React.FC<{
  layer: StageLayer;
  updateLayer: (summary: string, patch: Partial<StageLayer>) => void;
  bindTarget: (kind: 'lookAt' | 'focus', nodeName: string) => void;
  hasBeat: boolean;
}> = ({ layer, updateLayer, bindTarget, hasBeat }) => {
  const meta = useMemo(() => readGlbMetadata(layer.glbDataUrl), [layer.glbDataUrl]);
  const overrides = layer.glbNodeOverrides ?? [];
  if (!meta) {
    return (
      <div data-testid="glb-scene-tree" style={{ fontSize: '10px', opacity: 0.72, padding: '6px 0' }}>
        GLB metadata unreadable — node names unknown for this file.
      </div>
    );
  }
  return (
    <div
      data-testid="glb-scene-tree"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        padding: '9px',
        background: 'var(--m2m-bg-inset)',
        borderRadius: 'var(--m2m-radius-sm)',
        border: '1px solid var(--m2m-border-subtle)',
        maxWidth: '100%',
      }}
    >
      <span className="m2m-label">GLB SCENE GRAPH ({meta.nodeNames.length} named nodes)</span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '220px', overflowY: 'auto' }}>
        {meta.nodeNames.map((name) => {
          const existing = overrides.find((override) => override.nodeName === name);
          return (
            <div key={name} style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
              <span className="m2m-mono" style={{ fontSize: '10px', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={name}>
                {name}
              </span>
              <button
                type="button"
                className="m2m-btn m2m-btn-ghost"
                disabled={Boolean(existing)}
                title={existing ? 'Override already exists for this node' : 'Add a gentle spin override for this node'}
                onClick={() => updateLayer(`Added GLB node override ${name}`, { glbNodeOverrides: [...overrides, { nodeName: name, spinSpeed: 0.25 }] })}
              >
                +Override
              </button>
              <button type="button" className="m2m-btn m2m-btn-ghost" disabled={!hasBeat} onClick={() => bindTarget('lookAt', name)} title="Bind as beat camera look-at target">
                LookAt
              </button>
              <button type="button" className="m2m-btn m2m-btn-ghost" disabled={!hasBeat} onClick={() => bindTarget('focus', name)} title="Bind as beat camera focus target">
                Focus
              </button>
            </div>
          );
        })}
        {meta.nodeNames.length === 0 && <span style={{ fontSize: '10px', opacity: 0.72 }}>This GLB has no named nodes.</span>}
      </div>
      <span className="m2m-label">EMBEDDED CLIPS ({meta.clipNames.length})</span>
      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
        {meta.clipNames.map((name) => (
          <button
            key={name}
            type="button"
            className={`m2m-btn ${layer.glbClipName === name ? '' : 'm2m-btn-ghost'}`}
            title={layer.glbClipName === name ? 'Clear this clip' : `Use clip ${name}`}
            onClick={() =>
              updateLayer(layer.glbClipName === name ? `Cleared GLB clip ${name}` : `Set GLB clip ${name}`, {
                glbClipName: layer.glbClipName === name ? undefined : name,
                glbClipIndex: undefined,
              })
            }
          >
            {name}
          </button>
        ))}
        {meta.clipNames.length === 0 && <span style={{ fontSize: '10px', opacity: 0.72 }}>No embedded animation clips.</span>}
      </div>
      <span className="m2m-mono" style={{ fontSize: '10px', opacity: 0.72 }}>
        {overrides.length} node override{overrides.length === 1 ? '' : 's'} active
        {layer.glbClipName ? ` · clip: ${layer.glbClipName}` : ''}
      </span>
    </div>
  );
};

/**
 * v0.14.6: Pre-Flight Geometry Inspector card (spec 2.3 F7). Mirrors the
 * compiled result the Stage render uses — watertight / faces / components /
 * near_miss / missed_cut / open_at — and logs compile errors instead of a
 * blank stage. Selector: data-m2m-preflight (E2E pins).
 */
function ParametricPreflightCard({ layer }: { layer: StageLayer }) {
  const epoch = useSyncExternalStore(subscribeParametricCompile, parametricCompileEpoch, () => 0);
  const script = layer.parametricScript3d ?? '';
  useEffect(() => {
    if (script && parametricCompileState(script) === 'pending') void compileParametric(script);
  }, [script, epoch]);
  if (!script) return null;
  const state = parametricCompileState(script);
  if (state === 'pending') {
    return (
      <div data-m2m-preflight="compiling" style={{ fontSize: 11, opacity: 0.7, letterSpacing: '0.04em', margin: '6px 0' }}>
        COMPILING SCRIPT…
      </div>
    );
  }
  const compiled: CompiledParametric | undefined = peekParametric(script);
  if (!compiled) return null;
  if (!compiled.ok) {
    const first = compiled.errors[0];
    return (
      <div
        data-m2m-preflight="error"
        style={{ fontSize: 11, margin: '6px 0', border: '1px solid var(--m2m-danger-border)', borderRadius: 6, padding: '6px 8px', background: 'var(--m2m-danger-bg)' }}
      >
        SCRIPT ERROR{first ? ` — line ${first.line}: ${first.message}` : ''}
        {compiled.errors.length > 1 ? ` (+${compiled.errors.length - 1} more)` : ''}
      </div>
    );
  }
  const issues = compiled.issues.map((i) => i.kind);
  const hasIssues = issues.length > 0;
  const firstIssue = compiled.issues[0];
  return (
    <div
      data-m2m-preflight={
        hasIssues
          ? issues.includes('near_miss') && issues.includes('missed_cut')
            ? 'near_miss'
            : issues.includes('missed_cut')
              ? 'missed_cut'
              : 'open_at'
          : 'clean'
      }
      style={{
        fontSize: 11,
        margin: '6px 0',
        letterSpacing: '0.04em',
        border: `1px solid ${hasIssues ? 'var(--m2m-danger-border)' : 'var(--m2m-success-border)'}`,
        borderRadius: 6,
        padding: '6px 8px',
        background: hasIssues ? 'var(--m2m-danger-bg)' : 'var(--m2m-success-bg)',
      }}
    >
      <strong>PREFLIGHT</strong>{' '}
      <span data-m2m-preflight-stats>
        {compiled.parts.length} parts · {compiled.parts.reduce((n, pt) => n + pt.faces, 0)} faces ·{' '}
        {compiled.parts.filter((pt) => pt.watertight).length}/{compiled.parts.length} watertight
      </span>
      {hasIssues ? (
        <div data-m2m-preflight-message style={{ marginTop: 4, opacity: 0.9 }}>
          {issues.join(' · ')} — {firstIssue.message}
          {compiled.issues.length > 1 ? ` (+${compiled.issues.length - 1} more)` : ''}
        </div>
      ) : (
        <div data-m2m-preflight-message style={{ marginTop: 4, opacity: 0.8 }}>
          all parts watertight · no near_miss / missed_cut
        </div>
      )}
    </div>
  );
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({ forcedSection, proMode = true }) => {
  const inspectorTab = useStudioStore((s) => s.inspectorTab);
  const setInspectorTab = useStudioStore((s) => s.setInspectorTab);
  const activeTab = forcedSection ?? inspectorTab;
  const [partTreeExpanded, setPartTreeExpanded] = useState(true);

  const fontFileRef = useRef<HTMLInputElement | null>(null);
  const bgPhotoRef = useRef<HTMLInputElement | null>(null);
  const replaceLogoRef = useRef<HTMLInputElement | null>(null);
  const replaceGlbRef = useRef<HTMLInputElement | null>(null);
  const [logoTrace, setLogoTrace] = useState<{ result: LogoTraceResult; vectorIds: string[]; originalLayerId: string; originalDataUrl: string; originalOpacity: number } | null>(null);
  const [logoTraceBusy, setLogoTraceBusy] = useState(false);
  const [logoTraceError, setLogoTraceError] = useState('');
  const [logoTraceMode, setLogoTraceMode] = useState<'monochrome' | 'color'>('color');
  const [logoTraceColors, setLogoTraceColors] = useState(6);
  const [logoTraceFidelity, setLogoTraceFidelity] = useState(0.78);
  const [logoTraceIsolate, setLogoTraceIsolate] = useState(true);
  // Vector Trace Engine v2 (proposal §3) — client-side, Web-Worker backed.
  const [traceV2, setTraceV2] = useState<VectorTraceResult | null>(null);
  const [traceV2Source, setTraceV2Source] = useState<RasterImage | null>(null);
  const [traceV2Busy, setTraceV2Busy] = useState(false);
  const [traceV2Error, setTraceV2Error] = useState('');
  const [traceV2Mode, setTraceV2Mode] = useState<'celArt' | 'logo' | 'silhouette'>('celArt');
  const [traceV2Colors, setTraceV2Colors] = useState(8);
  const [traceV2Fidelity, setTraceV2Fidelity] = useState(70);
  const [traceV2Split, setTraceV2Split] = useState(0.5);
  const [traceV2Advanced, setTraceV2Advanced] = useState(false);
  const [traceV2BgMode, setTraceV2BgMode] = useState<'autoGradient' | 'alpha' | 'keepAsLayer' | 'none'>('autoGradient');
  const [traceV2FitGradients, setTraceV2FitGradients] = useState(true);
  const [traceV2CurveStyle, setTraceV2CurveStyle] = useState<'adaptive' | 'polyline'>('adaptive');
  const [traceV2Corner, setTraceV2Corner] = useState(130);
  const [traceV2Stacking, setTraceV2Stacking] = useState<'paintersOverlap' | 'cutout'>('paintersOverlap');
  const [traceV2Despeckle, setTraceV2Despeckle] = useState(50);
  const [traceV2HideSource, setTraceV2HideSource] = useState(true);
  const [traceV2Exclude, setTraceV2Exclude] = useState<string[]>([]);
  const [traceV2Recolors, setTraceV2Recolors] = useState<Record<string, string>>({});
  const [traceV2Merges, setTraceV2Merges] = useState<Record<string, string>>({});
  const traceV2WipeRef = useRef<HTMLCanvasElement | null>(null);
  const [decalFace, setDecalFace] = useState<'front' | 'back' | 'left' | 'right' | 'top' | 'bottom'>('front');
  const selectedVectorNodeIndex = useStudioStore((s) => s.vectorSelectedNodes[0] ?? 0);
  const setSelectedVectorNodeIndex = (value: number | ((previous: number) => number)) => useStudioStore.getState().setVectorSelectedNodes([typeof value === 'function' ? value(useStudioStore.getState().vectorSelectedNodes[0] ?? 0) : value]);

  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const selectedLayerId = useStudioStore((s) => s.selectedLayerId);
  const selectLayer = useStudioStore((s) => s.selectLayer);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);
  const updateSelectedLayer = useStudioStore((s) => s.updateSelectedLayer);
  const updateActiveFaceDecal = (patch: Partial<Primitive3DFaceDecal>) => {
    if (!selectedLayer || selectedLayer.kind !== 'model3d') return;
    const current = selectedLayer.faceDecals[decalFace];
    const next = current
      ? { ...current, ...patch }
      : { kind: 'text' as const, text: 'M2M', color: DEFAULT_FACE_DECAL_COLOR, scale: 0.58, ...patch };
    updateSelectedLayer(`Updated ${decalFace} face decal`, { faceDecals: { ...selectedLayer.faceDecals, [decalFace]: next } });
  };
  const duplicateSelectedLayer = useStudioStore((s) => s.duplicateSelectedLayer);
  const deleteSelectedLayer = useStudioStore((s) => s.deleteSelectedLayer);
  const reorderSelectedLayer = useStudioStore((s) => s.reorderSelectedLayer);
  const triggerMotionPreview = useStudioStore((s) => s.triggerMotionPreview);
  const applyBeatChoreographyStagger = useStudioStore((s) => s.applyBeatChoreographyStagger);
  const qaReport = useStudioStore((s) => s.qaReport);

  if (!activeProject) return null;
  const { doc } = activeProject;
  const selectedBeat = doc.beats.find((b) => b.id === selectedBeatId) ?? doc.beats[0];
  const selectedBeatDurationSec = selectedBeat?.durationSec ?? 4;
  const beatIdx = doc.beats.findIndex((b) => b.id === selectedBeat?.id);
  const selectedLayer = selectedBeat?.layers.find((l) => l.id === selectedLayerId) ?? null;
  const selectedLayerStartSeconds = selectedLayer ? selectedLayer.inSec ?? selectedLayer.delaySec : 0;
  const canSetLayerOutTime = Boolean(selectedBeat && selectedLayer && selectedLayerStartSeconds < selectedBeat.durationSec - 0.01);
  const readFloor = selectedBeat ? computeBeatReadTimeFloorSec(selectedBeat) : 1.8;

  const updateSelectedBeat = (summary: string, patch: Partial<typeof selectedBeat>) => {
    if (!selectedBeat) return;
    mutateDoc('update_beat', summary, (draft) => ({
      ...draft,
      beats: draft.beats.map((b) => (b.id === selectedBeat.id ? { ...b, ...patch } : b)),
    }));
  };
  /** Phase 3.2: GLB tree LookAt/Focus buttons bind a real node name as a live camera target. */
  const bindGlbCameraTarget = (kind: 'lookAt' | 'focus', nodeName: string) => {
    if (!selectedBeat || !selectedLayer) return;
    const ref = { layerId: selectedLayer.id, partId: nodeName };
    updateSelectedBeat(kind === 'lookAt' ? `Bound look-at to GLB node ${nodeName}` : `Bound focus to GLB node ${nodeName}`, {
      camera: { ...selectedBeat.camera, ...(kind === 'lookAt' ? { lookAtTarget: ref } : { focusTarget: ref }) },
    });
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

  const handleReplaceLayerLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      updateSelectedLayer('Replaced layer graphic', { logoDataUrl: dataUrl, name: file.name.slice(0, 24) });
    };
    reader.readAsDataURL(file);
  };

  const handleTraceSelectedLogo = async () => {
    if (!selectedLayer || selectedLayer.kind !== 'logo' || !selectedLayer.logoDataUrl) return;
    setLogoTraceBusy(true);
    setLogoTraceError('');
    try {
      const result = await traceLogoDataUrl(selectedLayer.logoDataUrl, { mode: logoTraceMode, colors: logoTraceColors, fidelity: logoTraceFidelity, backgroundIsolation: logoTraceIsolate });
      if (result.paths.length === 0) throw new Error('No usable foreground paths were detected. Try Monochrome mode or disable background isolation.');
      const traceStamp = Date.now().toString(36);
      const traceGroupId = `logo-dna-${traceStamp}`;
      const vectorIds = result.paths.map((_, i) => `logo-trace-${traceStamp}-${i}`);
      const traceDims = resolvePixelDimensions(doc.format.aspectRatio, '1080p');
      const traceWidthPct = Math.min(selectedLayer.widthPct, 14 * (Math.min(traceDims.width, traceDims.height) / traceDims.width) * (result.width / result.height) * (selectedLayer.heightScale ?? 1));
      mutateDoc('trace_logo_dna', `Traced logo at ${result.similarity}% similarity`, (d) => ({ ...d, beats: d.beats.map((beat) => beat.id !== selectedBeat.id ? beat : ({ ...beat, layers: [...beat.layers, ...result.paths.map((path, i) => ({ ...selectedLayer, id: vectorIds[i], kind: 'vector' as const, name: path.semanticName, groupId: traceGroupId, x: Math.min(92, selectedLayer.x + 8), y: selectedLayer.y, widthPct: traceWidthPct, logoDataUrl: '', vectorPrimitive: 'path' as const, vectorPathData: path.pathData, vectorViewBox: `0 0 ${result.width} ${result.height}`, vectorFill: { kind: 'solid' as const, color: path.color, secondaryColor: path.color, angleDeg: 0, opacity: 1 }, vectorStroke: { kind: 'none' as const, color: 'none', secondaryColor: 'none', angleDeg: 0, opacity: 1 }, vectorStrokeWidth: 0, vectorSemanticParts: [path.semanticName] }))] })) }));
      setLogoTrace({ result, vectorIds, originalLayerId: selectedLayer.id, originalDataUrl: selectedLayer.logoDataUrl, originalOpacity: selectedLayer.opacity });
    } catch (error) { setLogoTraceError(error instanceof Error ? error.message : 'Logo trace failed.'); } finally { setLogoTraceBusy(false); }
  };

  const rejectLogoTrace = () => {
    if (!logoTrace) return;
    const traced = new Set(logoTrace.vectorIds);
    mutateDoc('reject_logo_dna', 'Rejected logo trace and restored original raster', (d) => ({ ...d, beats: d.beats.map((beat) => ({ ...beat, layers: beat.layers.filter((layer) => !traced.has(layer.id)).map((layer) => layer.id === logoTrace.originalLayerId ? { ...layer, opacity: logoTrace.originalOpacity } : layer) })) }));
    setLogoTrace(null);
  };

  const approveLogoTrace = () => {
    if (!logoTrace) return;
    mutateDoc('approve_logo_dna', `Approved editable logo trace at ${logoTrace.result.similarity}% similarity`, (d) => ({ ...d, beats: d.beats.map((beat) => ({ ...beat, layers: beat.layers.filter((layer) => layer.id !== logoTrace.originalLayerId) })) }));
    setLogoTrace(null);
  };

  // ---- Vector Trace v2 handlers (§3 panel → §4 op) --------------------
  const traceableV2 =
    selectedLayer && ((selectedLayer.kind === 'logo' && selectedLayer.logoDataUrl) || (selectedLayer.kind === 'media' && selectedLayer.mediaUrl))
      ? selectedLayer
      : null;

  const traceV2Options = (): TraceImageToVectorsOptions => ({
    mode: traceV2Mode,
    maxColors: traceV2Colors,
    fidelity: traceV2Fidelity,
    backgroundMode: traceV2BgMode,
    fitGradients: traceV2FitGradients,
    detectHighlights: false,
    stackingMode: traceV2Stacking,
    cornerThresholdDeg: traceV2Corner,
    despeckle: traceV2Despeckle,
    splitMode: 'parts',
    hideSource: traceV2HideSource,
  });

  const handleRunTraceV2 = async () => {
    const url = traceableV2?.kind === 'logo' ? traceableV2.logoDataUrl : traceableV2?.mediaUrl;
    if (!traceableV2 || !url) return;
    setTraceV2Busy(true);
    setTraceV2Error('');
    try {
      const raster = await rasterFromDataUrl(url);
      const run = getSharedTraceClient().trace(raster, traceV2Options());
      const result = await run.promise;
      if (!result.layers.length) throw new Error('No foreground layers were detected. Try another mode or lower Max Colors.');
      setTraceV2(result);
      setTraceV2Source(raster);
      setTraceV2Exclude([]);
      setTraceV2Recolors({});
      setTraceV2Merges({});
    } catch (error) {
      setTraceV2Error(formatTraceV2Error(error));
    } finally {
      setTraceV2Busy(false);
    }
  };

  // Palette chips (§3): exclude drops the swatch, edit recolors, merge folds
  // it into another swatch — all applied to the RESULT before the op runs.
  const finalTraceV2 = useMemo<VectorTraceResult | null>(() => {
    if (!traceV2) return null;
    let layers: TraceLayerPayload[] = traceV2.layers;
    const remaps = Object.entries(traceV2Merges)
      .map(([from, to]) => ({ from, to }))
      .concat(Object.entries(traceV2Recolors).map(([from, to]) => ({ from, to })));
    if (remaps.length) {
      const apply = (list: TraceLayerPayload[]): TraceLayerPayload[] =>
        list.map((layer) => {
          const recolor = (color: string): string => {
            let next = color;
            for (const remap of remaps) if (next.toUpperCase() === remap.from.toUpperCase()) next = remap.to;
            return next;
          };
          const fill = { ...layer.fill, color: recolor(layer.fill.color), secondaryColor: recolor(layer.fill.secondaryColor) };
          if (fill.stops) fill.stops = fill.stops.map((stop) => ({ ...stop, color: recolor(stop.color) }));
          return { ...layer, color: recolor(layer.color), fill };
        });
      layers = apply(layers);
    }
    if (traceV2Exclude.length) {
      const dropped = new Set(traceV2Exclude.map((c) => c.toUpperCase()));
      const kept = layers.filter((layer) => !dropped.has(layer.color.toUpperCase()));
      if (kept.length) layers = kept;
    }
    const palette = [...new Set(layers.map((layer) => layer.color))];
    return { ...traceV2, layers, palette };
  }, [traceV2, traceV2Exclude, traceV2Recolors, traceV2Merges]);

  // Split-wipe preview: source raster | rasterized trace, wipe at traceV2Split.
  useEffect(() => {
    const canvas = traceV2WipeRef.current;
    if (!canvas || !traceV2 || !traceV2Source || !finalTraceV2) return;
    const width = Math.min(640, traceV2Source.width);
    const height = Math.max(1, Math.round((width * traceV2Source.height) / traceV2Source.width));
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const sourceData = new ImageData(traceV2Source.width, traceV2Source.height);
    sourceData.data.set(traceV2Source.data);
    const traceBytes = rasterizeTraceLayers(
      finalTraceV2.layers.map((layer) => ({ pathData: layer.pathData, fill: layer.fill, viewBox: finalTraceV2.viewBox, opacity: layer.opacity })),
      finalTraceV2.width,
      finalTraceV2.height
    );
    const traceData = new ImageData(finalTraceV2.width, finalTraceV2.height);
    traceData.data.set(traceBytes);
    const splitX = Math.round(width * traceV2Split);
    // Left: source, right: trace (drawn into an offscreen pair, then wiped).
    const sourceBitmap = document.createElement('canvas');
    sourceBitmap.width = width;
    sourceBitmap.height = height;
    sourceBitmap.getContext('2d')?.putImageData(sourceData, 0, 0);
    const traceBitmap = document.createElement('canvas');
    traceBitmap.width = width;
    traceBitmap.height = height;
    traceBitmap.getContext('2d')?.putImageData(traceData, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(sourceBitmap, 0, 0, width, height);
    ctx.drawImage(traceBitmap, splitX, 0, width - splitX, height, splitX, 0, width - splitX, height);
    // Divider is a DOM overlay (var(--m2m-text)) — raw colors are token-guarded.
  }, [traceV2, traceV2Source, finalTraceV2, traceV2Split]);

  const handleApplyTraceV2 = () => {
    if (!finalTraceV2 || !traceableV2) return;
    const layerId = traceableV2.id;
    const options = { ...traceV2Options(), result: finalTraceV2 };
    const match = Math.round(finalTraceV2.score.composite * 100);
    try {
      mutateDoc(
        'trace_image_vectors',
        `Traced ${traceableV2.name} → ${finalTraceV2.layers.length} vector layers at ${match}% honest match`,
        (d) => applyStudioEdit(d, { operation: 'traceImageToVectors', targetIds: [layerId], options })
      );
      setTraceV2(null);
      setTraceV2Source(null);
      setTraceV2Error('');
    } catch (error) {
      setTraceV2Error(formatTraceV2Error(error));
    }
  };

  const handleDiscardTraceV2 = () => {
    setTraceV2(null);
    setTraceV2Source(null);
    setTraceV2Error('');
  };

  const activeBackground = selectedBeat?.backgroundOverride?.enabled ? selectedBeat.backgroundOverride : doc.background;
  const activeFamily = isSolidBackground(activeBackground) ? 'solid' : activeBackground.family;
  const familyPresets = BACKGROUND_PRESETS_BY_FAMILY[activeFamily] ?? BACKGROUND_PRESETS_BY_FAMILY.grid;
  const layerBounds = selectedLayer ? layerAuthoringBounds(selectedLayer, selectedBeat) : undefined;

  const activeWidgetKind =
    selectedLayer?.kind === 'widget' && selectedLayer.widgetKind && selectedLayer.widgetKind !== 'none'
      ? selectedLayer.widgetKind
      : 'DualRailEasing';
  const widgetDefaults = getDefaultWidgetData(activeWidgetKind);
  const currentWidgetData = selectedLayer?.widgetData ?? widgetDefaults;
  const widgetFields = WIDGET_FIELD_CONFIG[activeWidgetKind];

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--m2m-bg-surface)' }}>
      {logoTrace && <div style={{ margin: '8px', padding: '10px', border: '1px solid var(--m2m-border-accent)', borderRadius: 'var(--m2m-radius-md)', background: 'var(--m2m-bg-panel)', fontSize: '11px', lineHeight: 1.5, zIndex: 3 }}><strong>Logo DNA trace awaiting approval</strong><br />{logoTrace.result.similarity}% similarity · {logoTrace.result.paths.length} editable vector layer{logoTrace.result.paths.length === 1 ? '' : 's'} · {logoTrace.result.complexity} paths<div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px', marginTop: '6px' }}><img src={logoTrace.originalDataUrl} alt="Original logo" style={{ width: '100%', maxHeight: '64px', objectFit: 'contain' }} /><img src={logoTrace.result.heatmapDataUrl} alt="Difference heatmap" style={{ width: '100%', maxHeight: '64px', objectFit: 'contain' }} /></div><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px', marginTop: '7px' }}><button type="button" className="m2m-btn m2m-btn-primary" onClick={approveLogoTrace}>Approve & Remove Raster</button><button type="button" className="m2m-btn" onClick={() => { mutateDoc('keep_logo_dna', 'Kept raster and vector logo layers', (d) => ({ ...d, beats: d.beats.map((beat) => ({ ...beat, layers: beat.layers.map((layer) => layer.id === logoTrace.originalLayerId ? { ...layer, opacity: logoTrace.originalOpacity } : layer) })) })); setLogoTrace(null); }}>Keep Both</button><button type="button" className="m2m-btn" onClick={rejectLogoTrace}>Reject & Restore Raster</button></div></div>}
      {!forcedSection && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: '4px',
            padding: '10px 10px',
            borderBottom: '1px solid var(--m2m-border-subtle)',
          }}
        >
          {[
            { id: 'properties' as const, label: 'Props', icon: <SlidersHorizontal size={13} /> },
            { id: 'look' as const, label: 'Style', icon: <Palette size={13} /> },
            { id: 'camera' as const, label: 'Camera', icon: <Camera size={13} /> },
            { id: 'format' as const, label: 'Audio', icon: <Volume2 size={13} /> },
          ].map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setInspectorTab(item.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  padding: '6px 3px',
                  fontSize: 'var(--m2m-font-md)',
                  fontWeight: 600,
                  minWidth: 0,
                  borderRadius: 'var(--m2m-radius-sm)',
                  border: `1px solid ${active ? 'var(--m2m-border-accent)' : 'transparent'}`,
                  background: active ? 'var(--m2m-accent-soft)' : 'transparent',
                  color: active ? 'var(--m2m-text-primary)' : 'var(--m2m-text-secondary)',
                  cursor: 'pointer',
                }}
              >
                {item.icon}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.label}
                </span>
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
        {/* ===================================================================
            1. SELECTED BEAT OR SELECTED ELEMENT PROPERTIES TAB
           =================================================================== */}
        {activeTab === 'properties' && (
          <>
            <AdvancedEngineSection tab="properties" doc={doc} beat={selectedBeat ?? null} layer={selectedLayer} mutateDoc={mutateDoc} />
            {!selectedLayer ? (
              selectedBeat ? (
                <>
                  {/* BEAT HEADER & LIVE PREVIEW */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      paddingBottom: '8px',
                      borderBottom: '1px solid var(--m2m-border-subtle)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                      <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
                        BEAT 0{beatIdx + 1}
                      </span>
                      <strong
                        style={{
                          fontSize: 'var(--m2m-font-base)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {selectedBeat.displayName || selectedBeat.role.toUpperCase()}
                      </strong>
                    </div>

                    <button
                      type="button"
                      className="m2m-btn m2m-btn-primary"
                      style={{ height: '27px', padding: '0 9px', fontSize: '11px', flexShrink: 0 }}
                      onClick={() => triggerMotionPreview('beatEntrance')}
                      title="Play real-time preview of this beat's choreography on stage"
                    >
                      <Play size={11} />
                      <span>Preview Beat</span>
                    </button>
                  </div>

                  {/* BEAT IDENTITY, ROLE & DURATION */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 1fr', gap: '8px' }}>
                    <div>
                      <label className="m2m-label">Beat Name</label>
                      <input
                        className="m2m-input"
                        aria-label="Rename beat"
                        title="Rename this beat"
                        placeholder={`Scene 0${beatIdx + 1}`}
                        value={selectedBeat.displayName}
                        onChange={(e) => updateSelectedBeat('Renamed beat', { displayName: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="m2m-label">Narrative Role</label>
                      <select
                        className="m2m-select"
                        value={selectedBeat.role}
                        onChange={(e) =>
                          updateSelectedBeat('Changed beat role', { role: e.target.value as BeatRole })
                        }
                      >
                        {beatRoleSchema.options.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                      <span style={{ color: 'var(--m2m-text-secondary)' }}>
                        Beat Duration (Read floor: {readFloor.toFixed(1)}s)
                      </span>
                      <span className="m2m-mono">{selectedBeat.durationSec.toFixed(2)}s</span>
                    </div>
                    <input
                      type="range"
                      min={1.0}
                      max={30.0}
                      step={0.1}
                      value={selectedBeat.durationSec}
                      onChange={(e) =>
                        updateSelectedBeat('Adjusted beat duration', { durationSec: Number(e.target.value), visualDurationSec: Number(e.target.value), visualDurationLocked: true })
                      }
                      style={{ width: '100%' }}
                    />
                  </div>

                  {/* ELEMENT SEQUENCING: ALL AT ONCE vs ONE AT A TIME */}
                  <div
                    style={{
                      padding: '10px',
                      borderRadius: 'var(--m2m-radius-md)',
                      background: 'var(--m2m-bg-inset)',
                      border: '1px solid var(--m2m-border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <span className="m2m-label">ELEMENT TIMING (ALL AT ONCE VS ONE AT A TIME)</span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '5px' }}>
                      {(
                        [
                          { id: 'simultaneous', label: 'All at Once', hint: '0s simultaneous' },
                          { id: 'staggerCascade', label: 'One at a Time', hint: 'Smooth cascade' },
                          { id: 'sequentialHold', label: 'Step-by-Step', hint: 'Full hold beats' },
                        ] as Array<{
                          id: 'simultaneous' | 'staggerCascade' | 'sequentialHold';
                          label: string;
                          hint: string;
                        }>
                      ).map((opt) => {
                        const active = (selectedBeat.staggerMode ?? 'staggerCascade') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className="m2m-btn"
                            onClick={() =>
                              applyBeatChoreographyStagger(opt.id, selectedBeat.staggerStepSec ?? 0.22)
                            }
                            style={{
                              padding: '6px 4px',
                              fontSize: '11px',
                              fontWeight: active ? 700 : 500,
                              borderColor: active ? 'var(--m2m-border-accent)' : undefined,
                              background: active ? 'var(--m2m-accent-soft)' : undefined,
                              justifyContent: 'center',
                            }}
                            title={opt.hint}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    {(selectedBeat.staggerMode ?? 'staggerCascade') !== 'simultaneous' && (
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--m2m-font-sm)' }}>
                          <span style={{ color: 'var(--m2m-text-secondary)' }}>Stagger Gap Between Elements</span>
                          <span className="m2m-mono">{(selectedBeat.staggerStepSec ?? 0.22).toFixed(2)}s</span>
                        </div>
                        <input
                          type="range"
                          min={0.08}
                          max={0.85}
                          step={0.04}
                          value={selectedBeat.staggerStepSec ?? 0.22}
                          onChange={(e) =>
                            applyBeatChoreographyStagger(
                              selectedBeat.staggerMode === 'sequentialHold'
                                ? 'sequentialHold'
                                : 'staggerCascade',
                              Number(e.target.value)
                            )
                          }
                          style={{ width: '100%' }}
                        />
                      </div>
                    )}
                  </div>

                  {/* SHARED CHILD ENTRANCE & EXIT INHERITANCE */}
                  <div
                    style={{
                      padding: '10px',
                      borderRadius: 'var(--m2m-radius-md)',
                      background: 'var(--m2m-bg-inset)',
                      border: '1px solid var(--m2m-border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="m2m-label">SHARED CHILD ENTRANCE & BEAT EXIT</span>
                      <button
                        type="button"
                        className="m2m-btn"
                        style={{ height: '23px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
                        onClick={() => triggerMotionPreview('layerExit')}
                      >
                        <Play size={10} /> Preview Exit
                      </button>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ minWidth: 0 }}>
                        <label className="m2m-label">Apply Entrance to All</label>
                        <select
                          className="m2m-select"
                          value={selectedBeat.childEntrance ?? ''}
                          onChange={(e) => {
                            const val = e.target.value as LayerEntrance | '';
                            if (!val) {
                              updateSelectedBeat('Cleared shared child entrance', { childEntrance: undefined });
                              return;
                            }
                            mutateDoc('beat_child_entrance', `Set all Beat 0${beatIdx + 1} layers to ${val}`, (d) => ({
                              ...d,
                              beats: d.beats.map((b) =>
                                b.id === selectedBeat.id
                                  ? {
                                      ...b,
                                      childEntrance: val,
                                      layers: b.layers.map((l) => ({ ...l, entrance: val })),
                                    }
                                  : b
                              ),
                            }));
                            triggerMotionPreview('beatEntrance');
                          }}
                        >
                          <option value="">Individual Per-Element</option>
                          {layerEntranceSchema.options.map((en) => (
                            <option key={en} value={en}>
                              {en}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div style={{ minWidth: 0 }}>
                        <label className="m2m-label">Shared Child Exit</label>
                        <select
                          className="m2m-select"
                          value={selectedBeat.childExit ?? 'none'}
                          onChange={(e) => {
                            const nextExit = e.target.value as LayerExit;
                            updateSelectedBeat(`Set Beat 0${beatIdx + 1} shared exit to ${nextExit}`, {
                              childExit: nextExit,
                            });
                            if (nextExit !== 'none') triggerMotionPreview('layerExit');
                          }}
                        >
                          {layerExitSchema.options.map((ex) => (
                            <option key={ex} value={ex}>
                              {ex === 'none'
                                ? 'None (Hold Until Cut)'
                                : ex === 'fadeOut'
                                ? 'Smooth Fade Out'
                                : ex === 'slideUpOut'
                                ? 'Slide Up Out'
                                : ex === 'slideDownOut'
                                ? 'Slide Down Out'
                                : ex === 'scaleShrinkOut'
                                ? 'Scale Shrink Out'
                                : ex === 'zoomPopOut'
                                ? 'Zoom Pop Out'
                                : 'Blur Dissolve Out'}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--m2m-text-muted)', lineHeight: 1.4 }}>
                      Child layers set to <strong>Inherit Beat Exit</strong> automatically animate out together with Shared Child Exit, or can override their own exit individually.
                    </div>
                  </div>

                  {/* BEAT TRANSITION OUT & MORPH CONTINUITY */}
                  <div
                    style={{
                      padding: '10px',
                      borderRadius: 'var(--m2m-radius-md)',
                      background: 'var(--m2m-bg-inset)',
                      border: '1px solid var(--m2m-border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="m2m-label">BEAT TRANSITION & MORPH CONTINUITY</span>
                      <button
                        type="button"
                        className="m2m-btn"
                        style={{ height: '23px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
                        onClick={() => triggerMotionPreview('beatTransition')}
                      >
                        <Play size={10} /> Preview Cut
                      </button>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '8px' }}>
                      <div>
                        <label className="m2m-label">Transition Into Next Beat</label>
                        <select
                          className="m2m-select"
                          value={selectedBeat.transitionOut}
                          onChange={(e) => {
                            const nextTr = e.target.value as TransitionPreset;
                            updateSelectedBeat('Changed beat transition out', { transitionOut: nextTr });
                            triggerMotionPreview('beatTransition');
                          }}
                        >
                          {transitionPresetSchema.options.map((tr) => (
                            <option key={tr} value={tr}>
                              {tr === 'magicMoveMorph'
                                ? 'magicMoveMorph (Shared Morph)'
                                : tr === 'floodShapeMorph'
                                ? 'floodShapeMorph (Color Flood)'
                                : tr === 'zPortalFlyThrough'
                                ? 'zPortalFlyThrough (Z-Portal Zoom)'
                                : tr}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="m2m-label">Morph Link ID</label>
                        <input
                          className="m2m-input m2m-mono"
                          placeholder="hero-card"
                          value={selectedBeat.morphId ?? ''}
                          onChange={(e) =>
                            updateSelectedBeat('Updated beat morphId', {
                              morphId: e.target.value || undefined,
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>

                  {/* PER-BEAT CUSTOM BACKGROUND OVERRIDE */}
                  <div
                    style={{
                      padding: '10px',
                      borderRadius: 'var(--m2m-radius-md)',
                      background: 'var(--m2m-bg-inset)',
                      border: '1px solid var(--m2m-border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="m2m-label">BEAT BACKGROUND</span>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: 'var(--m2m-font-md)', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(selectedBeat.backgroundOverride?.enabled)}
                          onChange={(e) =>
                            updateSelectedBeat('Toggled per-beat custom background', {
                              backgroundOverride: {
                                enabled: e.target.checked,
                                stageMood: selectedBeat.backgroundOverride?.stageMood ?? doc.background.stageMood,
                                family: selectedBeat.backgroundOverride?.family ?? doc.background.family,
                                preset: selectedBeat.backgroundOverride?.preset ?? doc.background.preset,
                                ...(selectedBeat.backgroundOverride?.customBgColor ? { customBgColor: selectedBeat.backgroundOverride.customBgColor } : {}),
                              },
                            })
                          }
                        />
                        <span>Custom for Beat 0{beatIdx + 1}</span>
                      </label>
                    </div>

                    {selectedBeat.backgroundOverride?.enabled && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <div>
                          <label className="m2m-label">Beat Mood</label>
                          <select
                            className="m2m-select"
                            value={selectedBeat.backgroundOverride.stageMood ?? doc.background.stageMood}
                            onChange={(e) =>
                              updateSelectedBeat('Changed beat background mood', {
                                backgroundOverride: {
                                  ...selectedBeat.backgroundOverride!,
                                  stageMood: e.target.value as StageMood,
                                },
                              })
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
                          <label className="m2m-label">Beat Backdrop Style</label>
                          <select
                            className="m2m-select"
                            value={selectedBeat.backgroundOverride.family ?? doc.background.family}
                            onChange={(e) => {
                              const nextFam = e.target.value as BackgroundFamily;
                              const firstPreset = BACKGROUND_PRESETS_BY_FAMILY[nextFam]?.[0]?.id ?? 'swissGrid';
                              updateSelectedBeat('Changed beat background style', {
                                backgroundOverride: {
                                  ...selectedBeat.backgroundOverride!,
                                  family: nextFam,
                                  preset: firstPreset,
                                },
                              });
                            }}
                          >
                            {backgroundFamilySchema.options.map((fam) => (
                              <option key={fam} value={fam}>
                                {fam}
                              </option>
                            ))}
                          </select>
                        </div>

                        {isSolidBackground(selectedBeat.backgroundOverride) && (
                          <div style={{ gridColumn: '1 / -1' }}>
                            <HexColorField label="Beat solid color" value={selectedBeat.backgroundOverride.customBgColor ?? resolveAccessibleStagePalette(doc, selectedBeat).bgBaseHex} onChange={(customBgColor) => updateSelectedBeat('Changed beat solid color', { backgroundOverride: { ...selectedBeat.backgroundOverride!, customBgColor } })} />
                            {selectedBeat.backgroundOverride.customBgColor && <button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => updateSelectedBeat('Reset beat solid color', { backgroundOverride: { ...selectedBeat.backgroundOverride!, customBgColor: undefined } })}>Use inherited / mood color</button>}
                          </div>
                        )}
                        <div style={{ gridColumn: '1 / -1' }}>
                          <label className="m2m-label">Beat Backdrop Preset</label>
                          <select
                            className="m2m-select"
                            value={effectiveBackgroundPreset({ family: selectedBeat.backgroundOverride.family ?? doc.background.family, preset: selectedBeat.backgroundOverride.preset ?? doc.background.preset })}
                            onChange={(e) =>
                              updateSelectedBeat('Changed beat background preset', {
                                backgroundOverride: {
                                  ...selectedBeat.backgroundOverride!,
                                  preset: e.target.value as BackgroundPreset,
                                },
                              })
                            }
                          >
                            {(
                              BACKGROUND_PRESETS_BY_FAMILY[
                                selectedBeat.backgroundOverride.family ?? doc.background.family
                              ] ?? []
                            ).map((pr) => (
                              <option key={pr.id} value={pr.id}>
                                {pr.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* VOICEOVER LINE */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                      <label className="m2m-label" style={{ marginBottom: 0 }}>Beat Voiceover / Narration Script</label>
                      {!forcedSection && (
                        <button
                          type="button"
                          className="m2m-btn m2m-btn-ghost"
                          style={{ height: '22px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
                          onClick={() => setInspectorTab('format')}
                          title="Open Global Audio Studio (Sound Packs, CC0 Music & TTS Voiceover)"
                        >
                          <Volume2 size={11} /> Audio Studio →
                        </button>
                      )}
                    </div>
                    <textarea
                      className="m2m-textarea"
                      rows={2}
                      value={selectedBeat.voiceoverLine}
                      onChange={(e) => updateSelectedBeat('Edited beat voiceover line', { voiceoverLine: e.target.value })}
                    />
                  </div>

                  {/* QUICK JUMP TO CHILD ELEMENTS IN THIS BEAT */}
                  {selectedBeat.layers.length > 0 && (
                    <div>
                      <span className="m2m-label">CHILD ELEMENTS IN BEAT 0{beatIdx + 1} (CLICK FOR PROPS &amp; AUDIO)</span>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', marginTop: '6px' }}>
                        {selectedBeat.layers.map((ly, li) => (
                          <button
                            key={ly.id}
                            type="button"
                            className="m2m-btn"
                            onClick={() => selectLayer(ly.id)}
                            style={{
                              justifyContent: 'space-between',
                              padding: '7px 9px',
                              fontSize: 'var(--m2m-font-md)',
                            }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                              <span className="m2m-badge m2m-mono" style={{ fontSize: 'var(--m2m-font-xs)' }}>
                                {li + 1} · {ly.kind}
                              </span>
                              <span
                                style={{
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {ly.name}
                              </span>
                            </span>
                            <span
                              className="m2m-mono"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                fontSize: '10px',
                                color: 'var(--m2m-text-muted)',
                                flexShrink: 0,
                              }}
                            >
                              {ly.soundCue === 'none' ? (
                                <span title="Element audio muted" style={{ color: 'var(--m2m-warn)', display: 'inline-flex' }}>
                                  <VolumeX size={11} />
                                </span>
                              ) : ly.soundCue && ly.soundCue !== 'auto' ? (
                                <span title={`Custom element sound: ${ly.soundCue}`} style={{ color: 'var(--m2m-ok)', display: 'inline-flex' }}>
                                  <Volume2 size={11} />
                                </span>
                              ) : null}
                              <span>
                                +{(ly.inSec ?? ly.delaySec).toFixed(2)}s · {ly.entrance}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : null
            ) : (
              <>
                {/* Breadcrumb back to Parent Beat Settings */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="m2m-btn"
                    style={{ height: '24px', padding: '0 8px', fontSize: '11px' }}
                    onClick={() => selectLayer(null)}
                    title="Inspect Beat-level choreography, shared exit, transition & custom background"
                  >
                    <ArrowLeft size={11} />
                    <span>Beat 0{beatIdx + 1} Settings</span>
                  </button>
                  <button
                    type="button"
                    className="m2m-btn"
                    style={{ height: '24px', padding: '0 8px', fontSize: '11px' }}
                    onClick={() => triggerMotionPreview('layerEntrance', selectedLayer.id)}
                    title="Replay this element's animation live on stage"
                  >
                    <Play size={10} />
                    <span>Preview Motion</span>
                  </button>
                </div>

                {/* Layer Identity + Lock / Order / Duplicate / Delete Toolbar */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '6px',
                    paddingBottom: '8px',
                    borderBottom: '1px solid var(--m2m-border-subtle)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      minWidth: 0,
                      overflow: 'hidden',
                    }}
                  >
                    <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
                      {selectedLayer.kind}
                    </span>
                    <strong
                      style={{
                        fontSize: 'var(--m2m-font-base)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {selectedLayer.name}
                    </strong>
                    {selectedLayer.locked && (
                      <span className="m2m-badge" style={{ fontSize: '10px', color: 'var(--m2m-warn)' }}>
                        Locked
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: '3px', flexShrink: 0 }}>
                    <button
                      type="button"
                      className="m2m-icon-btn"
                      style={{ width: '27px', height: '27px' }}
                      onClick={() =>
                        updateSelectedLayer(selectedLayer.locked ? 'Unlocked layer' : 'Locked layer', {
                          locked: !selectedLayer.locked,
                        })
                      }
                      title={selectedLayer.locked ? 'Unlock Layer' : 'Lock Layer'}
                    >
                      {selectedLayer.locked ? <Lock size={13} /> : <Unlock size={13} />}
                    </button>
                    <button
                      type="button"
                      className="m2m-icon-btn"
                      style={{ width: '27px', height: '27px' }}
                      onClick={() => reorderSelectedLayer('backward')}
                      title="Send Backward"
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      className="m2m-icon-btn"
                      style={{ width: '27px', height: '27px' }}
                      onClick={() => reorderSelectedLayer('forward')}
                      title="Bring Forward"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="m2m-icon-btn"
                      style={{ width: '27px', height: '27px' }}
                      onClick={duplicateSelectedLayer}
                      title="Duplicate Element"
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      className="m2m-icon-btn"
                      style={{ width: '27px', height: '27px', color: 'var(--m2m-danger)' }}
                      onClick={deleteSelectedLayer}
                      title="Delete Element"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {/* Phase 5: explicit motion authoring (keyframes, rigs, path motion, modifiers, morph, constraints) — Pro Mode only */}
                {proMode ? (
                  <MotionSystemsSection layer={selectedLayer} beat={selectedBeat} />
                ) : (
                  <div
                    data-testid="create-mode-inspector-hint"
                    style={{
                      padding: '7px 9px',
                      borderRadius: 'var(--m2m-radius-sm)',
                      background: 'var(--m2m-bg-inset)',
                      border: '1px solid var(--m2m-border-subtle)',
                      fontSize: '11px',
                      color: 'var(--m2m-text-secondary)',
                      lineHeight: 1.4,
                    }}
                  >
                    Create Mode — focused on copy, presets &amp; part styles. Switch to <strong>Pro Mode</strong> for keyframes, shaders &amp; physics.
                  </div>
                )}

                {/* A. CONTENT & EDITABLE WIDGET TEXT / DATA */}
                {selectedLayer.kind === 'text' && (
                  <>
                    <div>
                      <label className="m2m-label">Text Copy (*accent*, ~underline~, ==highlight pill==, / line break)</label>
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
                          max={16}
                          step={0.2}
                          value={selectedLayer.fontSizeMu}
                          onChange={(e) =>
                            updateSelectedLayer('Adjusted font size', { fontSizeMu: Number(e.target.value) })
                          }
                          style={{ width: '100%' }}
                        />
                      </div>

                      <div>
                        <label className="m2m-label">Weight</label>
                        <select
                          className="m2m-select"
                          value={selectedLayer.fontWeight}
                          onChange={(e) =>
                            updateSelectedLayer('Changed font weight', { fontWeight: Number(e.target.value) })
                          }
                        >
                          <option value={400}>400 Regular</option>
                          <option value={500}>500 Medium</option>
                          <option value={600}>600 SemiBold</option>
                          <option value={700}>700 Bold</option>
                          <option value={800}>800 ExtraBold</option>
                        </select>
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
                    </div>

                    {/* Phase A (A1): variable font axis channels. Only the axes the
                        resolved family actually exposes are offered, so a static face
                        never shows a control it cannot honour. */}
                    {(() => {
                      const roleKind =
                        selectedLayer.textRole === 'monoLabel'
                          ? 'mono'
                          : selectedLayer.textRole === 'subtitle' || selectedLayer.textRole === 'caption'
                            ? 'body'
                            : 'display';
                      const stack = resolveStageFontStack(
                        doc.typography.archetype,
                        roleKind,
                        doc.brandKit.customFontName
                      );
                      const family = selectedLayer.fontFamilyOverride ?? stack.fontFamily;
                      const support = fontAxisSupport(family);
                      if (!support.wght && !support.wdth && !support.slnt) return null;
                      const axes = resolveFontAxes(selectedLayer);
                      return (
                        <div style={{ display: 'grid', gap: '8px' }}>
                          <label className="m2m-label">Variable axes</label>
                          {support.wght && (
                            <div>
                              <label className="m2m-label">Weight axis ({Math.round(axes.weight)})</label>
                              <input
                                type="range"
                                min={FONT_AXIS_BOUNDS.weight.min}
                                max={FONT_AXIS_BOUNDS.weight.max}
                                step={1}
                                value={axes.weight}
                                onChange={(e) =>
                                  updateSelectedLayer('Adjusted font weight axis', {
                                    fontAxisWeight: Number(e.target.value),
                                  })
                                }
                                style={{ width: '100%' }}
                              />
                            </div>
                          )}
                          {support.wdth && (
                            <div>
                              <label className="m2m-label">Width axis ({axes.widthPct.toFixed(0)}%)</label>
                              <input
                                type="range"
                                min={FONT_AXIS_BOUNDS.widthPct.min}
                                max={FONT_AXIS_BOUNDS.widthPct.max}
                                step={1}
                                value={axes.widthPct}
                                onChange={(e) =>
                                  updateSelectedLayer('Adjusted font width axis', {
                                    fontAxisWidth: Number(e.target.value),
                                  })
                                }
                                style={{ width: '100%' }}
                              />
                            </div>
                          )}
                          {support.slnt && (
                            <div>
                              <label className="m2m-label">Slant axis ({axes.slantDeg.toFixed(1)}°)</label>
                              <input
                                type="range"
                                min={FONT_AXIS_BOUNDS.slantDeg.min}
                                max={FONT_AXIS_BOUNDS.slantDeg.max}
                                step={0.5}
                                value={axes.slantDeg}
                                onChange={(e) =>
                                  updateSelectedLayer('Adjusted font slant axis', {
                                    fontAxisSlant: Number(e.target.value),
                                  })
                                }
                                style={{ width: '100%' }}
                              />
                            </div>
                          )}
                          <button
                            className="m2m-btn"
                            style={{ fontSize: '11px', padding: '4px 8px' }}
                            onClick={() =>
                              updateSelectedLayer('Reset font axes', {
                                fontAxisWeight: undefined,
                                fontAxisWidth: undefined,
                                fontAxisSlant: undefined,
                              })
                            }
                          >
                            Reset axes
                          </button>
                        </div>
                      );
                    })()}
                  </>
                )}

                {selectedLayer.kind === 'metric' && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: '8px' }}>
                      <div>
                        <label className="m2m-label">Stat Value</label>
                        <input
                          className="m2m-input m2m-mono"
                          value={selectedLayer.metricValue ?? ''}
                          onChange={(e) => updateSelectedLayer('Edited metric value', { metricValue: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="m2m-label">Stat Caption</label>
                        <input
                          className="m2m-input"
                          value={selectedLayer.metricLabel ?? ''}
                          onChange={(e) => updateSelectedLayer('Edited metric label', { metricLabel: e.target.value })}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', alignItems: 'center' }}>
                      <div>
                        <label className="m2m-label">Stat Size ({selectedLayer.fontSizeMu.toFixed(1)}mu)</label>
                        <input
                          type="range"
                          min={4}
                          max={18}
                          step={0.3}
                          value={selectedLayer.fontSizeMu}
                          onChange={(e) =>
                            updateSelectedLayer('Adjusted metric font size', { fontSizeMu: Number(e.target.value) })
                          }
                          style={{ width: '100%' }}
                        />
                      </div>

                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer', marginTop: '10px' }}>
                        <input
                          type="checkbox"
                          checked={selectedLayer.countUp}
                          onChange={(e) => updateSelectedLayer('Toggled metric count-up', { countUp: e.target.checked })}
                        />
                        <span>Count-Up Animation</span>
                      </label>
                    </div>
                  </>
                )}

                {selectedLayer.kind === 'media' && (
                  <>
                    <span className="m2m-label">MEDIA SLOT FIT, SCALE &amp; SHAPE</span>
                    <MediaSlotControls
                      layer={selectedLayer}
                      onPatch={(patch) => updateSelectedLayer('Updated media slot fit/shape', patch)}
                    />
                  </>
                )}

                {selectedLayer.kind === 'widget' && (
                  <>
                    <span className="m2m-label">WIDGET CONTENT & EDITABLE DATA</span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '8px' }}>
                      <div>
                        <label className="m2m-label">Widget Type</label>
                        <select
                          className="m2m-select"
                          value={activeWidgetKind}
                          onChange={(e) => {
                            const nextKind = e.target.value as CardWidgetKind;
                            updateSelectedLayer('Switched widget type', {
                              widgetKind: nextKind,
                              name: nextKind,
                              widgetData: getDefaultWidgetData(nextKind),
                            });
                          }}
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
                        <label className="m2m-label">Card Style</label>
                        <select
                          className="m2m-select"
                          value={selectedLayer.cardChrome ?? 'glass'}
                          onChange={(e) =>
                            updateSelectedLayer('Changed widget card chrome', {
                              cardChrome: e.target.value as 'glass' | 'solid' | 'minimal' | 'none',
                            })
                          }
                        >
                          <option value="glass">Liquid Glass</option>
                          <option value="solid">Solid Card</option>
                          <option value="minimal">Borderless</option>
                          <option value="none">Frameless (No Card)</option>
                        </select>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                      <label className="m2m-label">Reveal Start (s)
                        <input
                          className="m2m-input"
                          type="number"
                          step="0.1"
                          min={0}
                          max={30}
                          value={selectedLayer.widgetData?.revealStartSec ?? 0}
                          onChange={(e) =>
                            updateSelectedLayer('Adjusted widget reveal start', {
                              widgetData: { ...(selectedLayer.widgetData ?? {}), revealStartSec: Math.max(0, Number(e.target.value) || 0) },
                            })
                          }
                        />
                      </label>
                      <label className="m2m-label">Reveal Dur (s)
                        <input
                          className="m2m-input"
                          type="number"
                          step="0.1"
                          min={0.1}
                          max={15}
                          placeholder="auto"
                          value={selectedLayer.widgetData?.revealDurationSec ?? ''}
                          onChange={(e) =>
                            updateSelectedLayer('Adjusted widget reveal duration', {
                              widgetData: {
                                ...(selectedLayer.widgetData ?? {}),
                                revealDurationSec: e.target.value === '' ? undefined : Math.max(0.1, Number(e.target.value) || 0.8),
                              },
                            })
                          }
                        />
                      </label>
                      <label className="m2m-label">Stagger (s)
                        <input
                          className="m2m-input"
                          type="number"
                          step="0.05"
                          min={0}
                          max={2}
                          value={selectedLayer.widgetData?.itemStaggerSec ?? 0.14}
                          onChange={(e) =>
                            updateSelectedLayer('Adjusted widget item stagger', {
                              widgetData: { ...(selectedLayer.widgetData ?? {}), itemStaggerSec: Math.max(0, Math.min(2, Number(e.target.value) || 0)) },
                            })
                          }
                        />
                      </label>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                      <label className="m2m-label">Roundness
                        <input
                          className="m2m-input"
                          type="number"
                          min={0}
                          max={48}
                          placeholder="auto"
                          value={selectedLayer.widgetCornerRadius ?? ''}
                          onChange={(e) =>
                            updateSelectedLayer('Adjusted widget roundness', {
                              widgetCornerRadius: e.target.value === '' ? undefined : Math.max(0, Math.min(48, Number(e.target.value) || 0)),
                            })
                          }
                        />
                      </label>
                      <label className="m2m-label">Padding
                        <input
                          className="m2m-input"
                          type="number"
                          min={4}
                          max={32}
                          placeholder="auto"
                          value={selectedLayer.widgetPadding ?? ''}
                          onChange={(e) =>
                            updateSelectedLayer('Adjusted widget padding', {
                              widgetPadding: e.target.value === '' ? undefined : Math.max(4, Math.min(32, Number(e.target.value) || 12)),
                            })
                          }
                        />
                      </label>
                      <label className="m2m-label">Border α
                        <input
                          className="m2m-input"
                          type="number"
                          step="0.05"
                          min={0}
                          max={1}
                          placeholder="auto"
                          value={selectedLayer.widgetBorderOpacity ?? ''}
                          onChange={(e) =>
                            updateSelectedLayer('Adjusted widget border opacity', {
                              widgetBorderOpacity: e.target.value === '' ? undefined : Math.max(0, Math.min(1, Number(e.target.value) || 0)),
                            })
                          }
                        />
                      </label>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <label className="m2m-label" style={{ display: 'flex', alignItems: 'center', gap: '6px', margin: 0 }}>
                        <span>Card Fill</span>
                        <input
                          type="color"
                          value={selectedLayer.widgetBgColor && /^#[0-9a-fA-F]{6}$/.test(selectedLayer.widgetBgColor) ? selectedLayer.widgetBgColor : doc.brandKit.secondary}
                          onChange={(e) =>
                            updateSelectedLayer('Changed widget background color', { widgetBgColor: e.target.value })
                          }
                        />
                      </label>
                      {selectedLayer.widgetBgColor && (
                        <button
                          type="button"
                          className="m2m-btn"
                          style={{ fontSize: '10px', padding: '2px 6px' }}
                          onClick={() => updateSelectedLayer('Reset widget background color', { widgetBgColor: undefined })}
                        >
                          Auto
                        </button>
                      )}
                      {activeWidgetKind === 'SparklineTrend' && (
                        <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--m2m-text-secondary)' }}>
                          <input
                            type="checkbox"
                            checked={selectedLayer.widgetAreaFill ?? true}
                            onChange={(e) => updateSelectedLayer('Toggled sparkline area fill', { widgetAreaFill: e.target.checked })}
                          />
                          Area Fill
                        </label>
                      )}
                      {activeWidgetKind === 'DonutRingChart' && (
                        <label className="m2m-label" style={{ display: 'flex', alignItems: 'center', gap: '5px', margin: 0 }}>
                          <span>Arc°</span>
                          <input
                            className="m2m-input"
                            style={{ width: '62px' }}
                            type="number"
                            min={90}
                            max={360}
                            step={15}
                            value={selectedLayer.widgetArcSpanDeg ?? 360}
                            onChange={(e) =>
                              updateSelectedLayer('Adjusted donut arc span', {
                                widgetArcSpanDeg: Math.max(90, Math.min(360, Number(e.target.value) || 360)),
                              })
                            }
                          />
                        </label>
                      )}
                    </div>

                    <button
                      type="button"
                      className="m2m-btn"
                      style={{ width: '100%', justifyContent: 'center', fontSize: 'var(--m2m-font-md)', fontWeight: 700 }}
                      onClick={() => {
                        const expanded = decomposeWidgetToLayers(selectedLayer);
                        if (expanded.length <= 1) return;
                        mutateDoc('detach_widget_layers', `Detached "${selectedLayer.name}" into ${expanded.length} editable layers`, (d) => ({
                          ...d,
                          beats: d.beats.map((b) =>
                            b.id === selectedBeat.id
                              ? {
                                  ...b,
                                  layers: b.layers.flatMap((l) => (l.id === selectedLayer.id ? expanded : [l])),
                                }
                              : b
                          ),
                        }));
                        selectLayer(expanded[1]?.id ?? expanded[0].id);
                      }}
                    >
                      Detach Widget to Editable Layers
                    </button>

                    <div>
                      <label className="m2m-label">Card Header Title (Optional)</label>
                      <input
                        className="m2m-input"
                        value={selectedLayer.widgetTitle ?? ''}
                        placeholder="Leave empty for clean headerless card"
                        onChange={(e) =>
                          updateSelectedLayer('Updated widget header', {
                            widgetTitle: e.target.value || undefined,
                          })
                        }
                      />
                    </div>

                    {widgetFields.primaryLabel && (
                      <div>
                        <label className="m2m-label">{widgetFields.primaryLabel}</label>
                        <input
                          className="m2m-input"
                          value={currentWidgetData.primaryText ?? widgetDefaults.primaryText}
                          onChange={(e) =>
                            updateSelectedLayer('Updated widget primary text', {
                              widgetData: {
                                ...widgetDefaults,
                                ...currentWidgetData,
                                primaryText: e.target.value,
                              },
                            })
                          }
                        />
                      </div>
                    )}

                    {widgetFields.secondaryLabel && (
                      <div>
                        <label className="m2m-label">{widgetFields.secondaryLabel}</label>
                        <input
                          className="m2m-input"
                          value={currentWidgetData.secondaryText ?? widgetDefaults.secondaryText}
                          onChange={(e) =>
                            updateSelectedLayer('Updated widget secondary text', {
                              widgetData: {
                                ...widgetDefaults,
                                ...currentWidgetData,
                                secondaryText: e.target.value,
                              },
                            })
                          }
                        />
                      </div>
                    )}

                    {widgetFields.itemsLabel && (
                      <div>
                        <label className="m2m-label">{widgetFields.itemsLabel}</label>
                        <textarea
                          className="m2m-textarea m2m-mono"
                          rows={3}
                          value={(currentWidgetData.items ?? widgetDefaults.items).join('\n')}
                          onChange={(e) =>
                            updateSelectedLayer('Updated widget items list', {
                              widgetData: {
                                ...widgetDefaults,
                                ...currentWidgetData,
                                items: e.target.value.split('\n'),
                              },
                            })
                          }
                        />
                      </div>
                    )}

                    {widgetFields.valuesLabel && (
                      <div>
                        <label className="m2m-label">{widgetFields.valuesLabel}</label>
                        <input
                          key={`${selectedLayer.id}-${activeWidgetKind}-vals`}
                          className="m2m-input m2m-mono"
                          defaultValue={(currentWidgetData.values ?? widgetDefaults.values).join(', ')}
                          onBlur={(e) => {
                            const nums = e.target.value
                              .split(',')
                              .map((s) => parseFloat(s.trim()))
                              .filter((n) => !Number.isNaN(n));
                            if (nums.length > 0) {
                              updateSelectedLayer('Updated widget data numbers', {
                                widgetData: {
                                  ...widgetDefaults,
                                  ...currentWidgetData,
                                  values: nums,
                                },
                              });
                            }
                          }}
                        />
                      </div>
                    )}
                  </>
                )}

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

                {selectedLayer.kind === 'vector' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <div><label className="m2m-label">Vector Primitive</label><select aria-label="Vector Primitive" className="m2m-select" value={selectedLayer.vectorPrimitive ?? 'path'} onChange={(e) => updateSelectedLayer('Changed vector primitive', { vectorPrimitive: e.target.value as VectorPrimitive, vectorPathData: '', vectorNodeTypes: {} })}>{vectorPrimitiveSchema.options.map((v) => <option key={v} value={v}>{v}</option>)}</select></div>
                      <div><label className="m2m-label">Stroke Width</label><DraftNumberInput ariaLabel="Stroke Width" min={0} max={1000000} step={0.2} value={selectedLayer.vectorStrokeWidth ?? 2} onCommit={(value) => updateSelectedLayer('Changed vector stroke', { vectorStrokeWidth: value })} /></div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <HexColorField label="Fill Color" value={selectedLayer.vectorFill?.color === 'none' ? doc.brandKit.inkDark : (selectedLayer.vectorFill?.color ?? doc.brandKit.accent)} onChange={(color) => updateSelectedLayer('Changed vector fill color', { vectorFill: { ...(selectedLayer.vectorFill ?? { kind: 'solid' }), kind: selectedLayer.vectorFill?.kind === 'none' ? 'solid' : (selectedLayer.vectorFill?.kind ?? 'solid'), color } })} />
                      <HexColorField label="Stroke Color" value={selectedLayer.vectorStroke?.color === 'none' ? doc.brandKit.inkDark : (selectedLayer.vectorStroke?.color ?? doc.brandKit.accent)} onChange={(color) => updateSelectedLayer('Changed vector stroke color', { vectorStroke: { ...(selectedLayer.vectorStroke ?? { kind: 'solid' }), kind: selectedLayer.vectorStroke?.kind === 'none' ? 'solid' : (selectedLayer.vectorStroke?.kind ?? 'solid'), color } })} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <div><label className="m2m-label">Fill Paint</label><select className="m2m-select" value={selectedLayer.vectorFill?.kind ?? 'solid'} onChange={(e) => updateSelectedLayer('Changed vector fill paint', { vectorFill: { ...(selectedLayer.vectorFill ?? { color: doc.brandKit.accent }), kind: e.target.value as 'none' | 'solid' | 'linearGradient' | 'radialGradient' } })}><option value="none">None</option><option value="solid">Solid</option><option value="linearGradient">Linear Gradient</option><option value="radialGradient">Radial Gradient</option></select></div>
                      <div><label className="m2m-label">Stroke Paint</label><select className="m2m-select" value={selectedLayer.vectorStroke?.kind ?? 'solid'} onChange={(e) => updateSelectedLayer('Changed vector stroke paint', { vectorStroke: { ...(selectedLayer.vectorStroke ?? { color: doc.brandKit.accent }), kind: e.target.value as 'none' | 'solid' | 'linearGradient' | 'radialGradient' } })}><option value="none">None</option><option value="solid">Solid</option><option value="linearGradient">Linear Gradient</option><option value="radialGradient">Radial Gradient</option></select></div>
                    </div>
                    {(selectedLayer.vectorFill?.kind === 'linearGradient' || selectedLayer.vectorFill?.kind === 'radialGradient') && <div style={{ padding: '8px', border: '1px solid var(--m2m-border-subtle)', borderRadius: 'var(--m2m-radius-sm)' }}><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span className="m2m-label">GRADIENT STOPS</span><button type="button" className="m2m-btn" disabled={(selectedLayer.vectorFill?.stops?.length ?? 2) >= 16} onClick={() => { const paint = selectedLayer.vectorFill ?? { kind: 'linearGradient' as const, color: doc.brandKit.accent, secondaryColor: doc.brandKit.secondary, angleDeg: 0, opacity: 1 }; const stops = paint.stops?.length ? paint.stops : [{ offset: 0, color: paint.color, opacity: 1 }, { offset: 1, color: paint.secondaryColor, opacity: 1 }]; updateSelectedLayer('Added gradient stop', { vectorFill: { ...paint, stops: [...stops, { offset: 0.5, color: doc.brandKit.secondary, opacity: 1 }].sort((a, b) => a.offset - b.offset) } }); }}>+ Stop</button></div>{(selectedLayer.vectorFill?.stops?.length ? selectedLayer.vectorFill.stops : [{ offset: 0, color: selectedLayer.vectorFill?.color ?? doc.brandKit.accent, opacity: 1 }, { offset: 1, color: selectedLayer.vectorFill?.secondaryColor ?? doc.brandKit.secondary, opacity: 1 }]).map((stop, index, stops) => <div key={index} style={{ display: 'grid', gridTemplateColumns: '42px 1fr 30px', gap: '6px', alignItems: 'center', marginTop: '6px' }}><input type="color" aria-label={`Gradient stop ${index + 1} color`} value={/^#[0-9a-f]{6}$/i.test(stop.color) ? stop.color : doc.brandKit.accent} onChange={(e) => { const paint = selectedLayer.vectorFill!; const next = [...stops]; next[index] = { ...stop, color: e.target.value }; updateSelectedLayer('Changed gradient stop color', { vectorFill: { ...paint, stops: next } }); }} /><input type="range" aria-label={`Gradient stop ${index + 1} position`} min={0} max={1} step={0.01} value={stop.offset} onChange={(e) => { const paint = selectedLayer.vectorFill!; const next = [...stops]; next[index] = { ...stop, offset: Number(e.target.value) }; updateSelectedLayer('Moved gradient stop', { vectorFill: { ...paint, stops: next.sort((a, b) => a.offset - b.offset) } }); }} /><button type="button" className="m2m-btn m2m-btn-ghost" disabled={stops.length <= 2} onClick={() => updateSelectedLayer('Removed gradient stop', { vectorFill: { ...selectedLayer.vectorFill!, stops: stops.filter((_, stopIndex) => stopIndex !== index) } })}>×</button></div>)}</div>}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}><div><label className="m2m-label">Stroke Cap</label><select className="m2m-select" value={selectedLayer.vectorStrokeLinecap ?? 'round'} onChange={(e) => updateSelectedLayer('Changed vector stroke cap', { vectorStrokeLinecap: e.target.value as 'butt' | 'round' | 'square' })}><option value="butt">Butt</option><option value="round">Round</option><option value="square">Square</option></select></div><div><label className="m2m-label">Stroke Join</label><select className="m2m-select" value={selectedLayer.vectorStrokeLinejoin ?? 'round'} onChange={(e) => updateSelectedLayer('Changed vector stroke join', { vectorStrokeLinejoin: e.target.value as 'miter' | 'round' | 'bevel' })}><option value="miter">Miter</option><option value="round">Round</option><option value="bevel">Bevel</option></select></div></div>
                    <div><label className="m2m-label">Dash Pattern</label><input className="m2m-input m2m-mono" value={selectedLayer.vectorDashArray ?? ''} placeholder="8 4" onChange={(e) => updateSelectedLayer('Changed vector dash pattern', { vectorDashArray: e.target.value })} /></div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                      <div><label className="m2m-label">Trim Start</label><DraftNumberInput ariaLabel="Trim Start" min={0} max={1} step={0.01} value={selectedLayer.vectorTrimStart ?? 0} onCommit={(value) => updateSelectedLayer('Changed trim start', { vectorTrimStart: value })} /></div>
                      <div><label className="m2m-label">Trim End</label><DraftNumberInput ariaLabel="Trim End" min={0} max={1} step={0.01} value={selectedLayer.vectorTrimEnd ?? 1} onCommit={(value) => updateSelectedLayer('Changed trim end', { vectorTrimEnd: value })} /></div>
                      <div><label className="m2m-label">Inner Radius</label><DraftNumberInput ariaLabel="Inner Radius" min={0.05} max={0.95} step={0.01} value={selectedLayer.vectorInnerRadius ?? 0.48} onCommit={(value) => updateSelectedLayer('Changed inner radius', { vectorInnerRadius: value })} /></div>
                    </div>
                    <VectorViewBoxField layer={selectedLayer} />
                    <VectorPathField layer={selectedLayer} />
                    {selectedLayer.vectorPrimitive !== 'path' && <button type="button" className="m2m-btn" onClick={() => useStudioStore.getState().executeVectorCommand('convert', {}, [selectedLayer.id])}>Convert {selectedLayer.vectorPrimitive} to Editable Path</button>}
                    {(selectedLayer.vectorPathData ?? '').trim() && <div className="m2m-vector-stack"><div className="m2m-vector-section-title"><span>PATH WORKBENCH</span><span>{countVectorAnchors(selectedLayer.vectorPathData ?? '')} anchors</span></div><div className="m2m-vector-grid"><button type="button" className="m2m-btn" onClick={() => useStudioStore.getState().executeVectorCommand('flipHorizontal', {}, [selectedLayer.id])}>Flip Horizontal</button><button type="button" className="m2m-btn" onClick={() => useStudioStore.getState().executeVectorCommand('flipVertical', {}, [selectedLayer.id])}>Flip Vertical</button><button type="button" className="m2m-btn" onClick={() => useStudioStore.getState().executeVectorCommand('rotate', { degrees: -90 }, [selectedLayer.id])}>Rotate -90</button><button type="button" className="m2m-btn" onClick={() => useStudioStore.getState().executeVectorCommand('rotate', { degrees: 90 }, [selectedLayer.id])}>Rotate +90</button><button type="button" className="m2m-btn" onClick={() => useStudioStore.getState().executeVectorCommand('normalize', {}, [selectedLayer.id])}>Normalize ViewBox</button></div></div>}
                    {(selectedLayer.vectorPathData ?? '').trim() && (() => { const nodes = listVectorNodes(selectedLayer.vectorPathData ?? ''); const node = nodes[Math.min(selectedVectorNodeIndex, Math.max(0, nodes.length - 1))]; return <div style={{ padding: '8px', border: '1px solid var(--m2m-border-accent)', borderRadius: 'var(--m2m-radius-sm)' }}><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span className="m2m-label">NODE EDITOR</span><span className="m2m-mono" style={{ fontSize: '10px' }}>{node ? `${Math.min(selectedVectorNodeIndex + 1, nodes.length)} / ${nodes.length} · ${node.command}` : 'No nodes'}</span></div>{node && <><div style={{ display: 'grid', gridTemplateColumns: '36px 1fr 36px', gap: '5px', marginTop: '6px' }}><button type="button" className="m2m-btn" onClick={() => setSelectedVectorNodeIndex((value) => Math.max(0, value - 1))}>‹</button><button type="button" className="m2m-btn" onClick={() => setSelectedVectorNodeIndex((value) => Math.min(nodes.length - 1, value + 1))}>Next Node</button><button type="button" className="m2m-btn" onClick={() => setSelectedVectorNodeIndex((value) => Math.min(nodes.length - 1, value + 1))}>›</button></div><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '6px' }}><div><label className="m2m-label">Node X</label><DraftNumberInput ariaLabel="Node X" min={-10000} max={10000} step={0.1} value={node.x} onCommit={(value) => updateSelectedLayer('Moved vector node X', { vectorPathData: moveVectorNode(selectedLayer.vectorPathData ?? '', node.index, value, node.y) })} /></div><div><label className="m2m-label">Node Y</label><DraftNumberInput ariaLabel="Node Y" min={-10000} max={10000} step={0.1} value={node.y} onCommit={(value) => updateSelectedLayer('Moved vector node Y', { vectorPathData: moveVectorNode(selectedLayer.vectorPathData ?? '', node.index, node.x, value) })} /></div></div>{node.outHandle && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '6px' }}><div><label className="m2m-label">Out Handle X</label><DraftNumberInput ariaLabel="Out Handle X" min={-10000} max={10000} step={0.1} value={node.outHandle.x} onCommit={(value) => updateSelectedLayer('Moved outgoing Bezier handle', { vectorPathData: moveVectorHandle(selectedLayer.vectorPathData ?? '', node.index, 'out', value, node.outHandle!.y) })} /></div><div><label className="m2m-label">Out Handle Y</label><DraftNumberInput ariaLabel="Out Handle Y" min={-10000} max={10000} step={0.1} value={node.outHandle.y} onCommit={(value) => updateSelectedLayer('Moved outgoing Bezier handle', { vectorPathData: moveVectorHandle(selectedLayer.vectorPathData ?? '', node.index, 'out', node.outHandle!.x, value) })} /></div></div>}<div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '5px', marginTop: '6px' }}><button type="button" className="m2m-btn" onClick={() => updateSelectedLayer('Opened vector path', { vectorPathData: openVectorPath(selectedLayer.vectorPathData ?? '') })}>Open</button><button type="button" className="m2m-btn" onClick={() => updateSelectedLayer('Closed vector path', { vectorPathData: closeVectorPath(selectedLayer.vectorPathData ?? '') })}>Close</button><button type="button" className="m2m-btn" disabled={node.index === 0} onClick={() => { updateSelectedLayer('Deleted vector node', { vectorPathData: deleteVectorNode(selectedLayer.vectorPathData ?? '', node.index) }); setSelectedVectorNodeIndex((value) => Math.max(0, value - 1)); }}>Delete</button></div><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px', marginTop: '5px' }}><button type="button" className="m2m-btn" onClick={() => updateSelectedLayer('Reversed vector path direction', { vectorPathData: reverseVectorPath(selectedLayer.vectorPathData ?? '') })}>Reverse Direction</button><button type="button" className="m2m-btn" onClick={() => updateSelectedLayer('Simplified vector path', { vectorPathData: simplifyVectorPath(selectedLayer.vectorPathData ?? '', 0.75) })}>Simplify</button></div><button type="button" className="m2m-btn" style={{ width: '100%', marginTop: '5px' }} onClick={() => { const next = nodes[Math.min(nodes.length - 1, selectedVectorNodeIndex + 1)] ?? node; updateSelectedLayer('Added vector node', { vectorPathData: addLineNodeAfter(selectedLayer.vectorPathData ?? '', node.index, (node.x + next.x) / 2, (node.y + next.y) / 2) }); }}>Add Node After</button><div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '5px', marginTop: '5px' }}>{(['corner', 'smooth', 'symmetric'] as const).map((nodeType) => <button key={nodeType} type="button" className="m2m-btn" onClick={() => updateSelectedLayer(`Converted node to ${nodeType}`, { vectorPathData: convertVectorNodeType(selectedLayer.vectorPathData ?? '', node.index, nodeType) })}>{nodeType[0].toUpperCase() + nodeType.slice(1)}</button>)}</div></>}</div>; })()}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                      <div><label className="m2m-label">Points</label><DraftNumberInput ariaLabel="Points" min={3} max={64} step={1} value={selectedLayer.vectorPoints ?? 5} onCommit={(value) => updateSelectedLayer('Changed vector points', { vectorPoints: value })} /></div>
                      <div><label className="m2m-label">Copies</label><DraftNumberInput ariaLabel="Copies" min={1} max={128} step={1} value={selectedLayer.vectorRepeaterCopies ?? 1} onCommit={(value) => updateSelectedLayer('Changed vector repeater', { vectorRepeaterCopies: value })} /></div>
                      <div><label className="m2m-label">Copy °</label><DraftNumberInput ariaLabel="Copy Rotation" min={-360} max={360} step={1} value={selectedLayer.vectorRepeaterRotation ?? 0} onCommit={(value) => updateSelectedLayer('Changed copy rotation', { vectorRepeaterRotation: value })} /></div>
                    </div>
                    <label className="m2m-check"><input type="checkbox" checked={Boolean(selectedLayer.vectorTrimAnimated)} onChange={(e) => updateSelectedLayer('Toggled vector draw-on', { vectorTrimAnimated: e.target.checked })} /> Animate path drawing</label>
                  </div>
                )}

                {selectedLayer.kind === 'vector' && <VectorInspector layer={selectedLayer} />}

                {selectedLayer.kind === 'rig2d' && selectedLayer.meshRig2d && (
                  <Rig2dLayerSection layer={selectedLayer} updateLayer={updateSelectedLayer} />
                )}

                {(selectedLayer.kind === 'duplicator' || selectedLayer.kind === 'icon' || selectedLayer.kind === 'cursor' || selectedLayer.kind === 'connector') && (
                  <div data-testid="primitive-layer-inspector" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <span className="m2m-label">PRIMITIVE · {selectedLayer.kind.toUpperCase()}</span>
                    {selectedLayer.kind === 'icon' && (
                      <div>
                        <label className="m2m-label">Icon Slug (lucide:name, ticker:SYM, brand:Name)</label>
                        <input className="m2m-input m2m-mono" value={selectedLayer.iconSlug ?? ''} placeholder="lucide:sparkles" onChange={(e) => updateSelectedLayer('Changed icon slug', { iconSlug: e.target.value || undefined })} />
                      </div>
                    )}
                    {selectedLayer.kind === 'duplicator' && (
                      <>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                          <div>
                            <label className="m2m-label">Distribution</label>
                            <select className="m2m-select" value={selectedLayer.duplicatorDistribution ?? 'grid'} onChange={(e) => updateSelectedLayer('Changed duplicator distribution', { duplicatorDistribution: e.target.value as typeof selectedLayer.duplicatorDistribution })}>
                              {(['grid', 'radial', 'sphere3D', 'orbitRing', 'masonryGrid', 'path'] as const).map((d) => <option key={d} value={d}>{d}</option>)}
                            </select>
                          </div>
                          <div><label className="m2m-label">Columns</label><DraftNumberInput ariaLabel="Duplicator columns" min={1} max={12} step={1} value={selectedLayer.duplicatorColumns ?? 5} onCommit={(v) => updateSelectedLayer('Changed duplicator columns', { duplicatorColumns: Math.round(v) })} /></div>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                          <div><label className="m2m-label">Ring Radius (%)</label><DraftNumberInput ariaLabel="Duplicator radius" min={2} max={48} step={1} value={selectedLayer.duplicatorRadiusPct ?? 28} onCommit={(v) => updateSelectedLayer('Changed duplicator radius', { duplicatorRadiusPct: v })} /></div>
                          <div><label className="m2m-label">Item Size (%)</label><DraftNumberInput ariaLabel="Duplicator item size" min={1} max={20} step={0.5} value={selectedLayer.duplicatorItemSizePct ?? 7} onCommit={(v) => updateSelectedLayer('Changed duplicator item size', { duplicatorItemSizePct: v })} /></div>
                        </div>
                        <div><label className="m2m-label">Orbit Speed (turns/s)</label><DraftNumberInput ariaLabel="Duplicator orbit speed" min={-2} max={2} step={0.05} value={selectedLayer.duplicatorOrbitSpeed ?? 0.3} onCommit={(v) => updateSelectedLayer('Changed duplicator orbit speed', { duplicatorOrbitSpeed: v })} /></div>
                        <label className="m2m-check"><input type="checkbox" checked={selectedLayer.duplicatorDepthBlur ?? true} onChange={(e) => updateSelectedLayer('Toggled duplicator depth blur', { duplicatorDepthBlur: e.target.checked })} /> Depth blur (sphere3D)</label>
                        {selectedLayer.duplicatorDistribution === 'path' && (
                          <>
                            <div>
                              <label className="m2m-label">Path Layer (vector sibling)</label>
                              <select className="m2m-select" value={selectedLayer.duplicatorPathLayerId ?? ''} onChange={(e) => updateSelectedLayer('Set duplicator path layer', { duplicatorPathLayerId: e.target.value || undefined })}>
                                <option value="">(none — grid fallback)</option>
                                {selectedBeat.layers.filter((l) => l.kind === 'vector' && l.id !== selectedLayer.id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                              </select>
                            </div>
                            <label className="m2m-check"><input type="checkbox" checked={Boolean(selectedLayer.duplicatorPathLoop)} onChange={(e) => updateSelectedLayer('Toggled path loop', { duplicatorPathLoop: e.target.checked })} /> Loop positions around the path</label>
                            <label className="m2m-check"><input type="checkbox" checked={Boolean(selectedLayer.duplicatorPathOrient)} onChange={(e) => updateSelectedLayer('Toggled path orient', { duplicatorPathOrient: e.target.checked })} /> Orient items to path tangent</label>
                          </>
                        )}
                        <div>
                          <label className="m2m-label">Items (one label per line, max 60)</label>
                          <textarea className="m2m-textarea m2m-mono" rows={4} value={(selectedLayer.duplicatorItems ?? []).map((it) => it.label).join('\n')} onChange={(e) => updateSelectedLayer('Edited duplicator items', { duplicatorItems: e.target.value.split('\n').slice(0, 60).map((label) => ({ label })) })} />
                        </div>
                      </>
                    )}
                    {selectedLayer.kind === 'cursor' && (
                      <>
                        <div>
                          <label className="m2m-label">Target Layer</label>
                          <select className="m2m-select" value={selectedLayer.cursorTargetLayerId ?? ''} onChange={(e) => updateSelectedLayer('Set cursor target', { cursorTargetLayerId: e.target.value || undefined })}>
                            <option value="">(none)</option>
                            {selectedBeat.layers.filter((l) => l.id !== selectedLayer.id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                          </select>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                          <div><label className="m2m-label">Arrive (s)</label><DraftNumberInput ariaLabel="Cursor arrive seconds" min={0.1} max={30} step={0.1} value={selectedLayer.cursorArriveSec ?? 0.8} onCommit={(v) => updateSelectedLayer('Changed cursor arrive', { cursorArriveSec: v })} /></div>
                          <label className="m2m-check"><input type="checkbox" checked={selectedLayer.cursorClick ?? true} onChange={(e) => updateSelectedLayer('Toggled cursor click', { cursorClick: e.target.checked })} /> Click ripple</label>
                        </div>
                      </>
                    )}
                    {selectedLayer.kind === 'connector' && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <div>
                          <label className="m2m-label">From Layer</label>
                          <select className="m2m-select" value={selectedLayer.connectorFromLayerId ?? ''} onChange={(e) => updateSelectedLayer('Set connector from', { connectorFromLayerId: e.target.value || undefined })}>
                            <option value="">(none)</option>
                            {selectedBeat.layers.filter((l) => l.id !== selectedLayer.id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="m2m-label">To Layer</label>
                          <select className="m2m-select" value={selectedLayer.connectorToLayerId ?? ''} onChange={(e) => updateSelectedLayer('Set connector to', { connectorToLayerId: e.target.value || undefined })}>
                            <option value="">(none)</option>
                            {selectedBeat.layers.filter((l) => l.id !== selectedLayer.id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                          </select>
                        </div>
                        <label className="m2m-check"><input type="checkbox" checked={selectedLayer.connectorPulse ?? true} onChange={(e) => updateSelectedLayer('Toggled connector pulse', { connectorPulse: e.target.checked })} /> Pulse</label>
                        <div><label className="m2m-label">Width (px)</label><DraftNumberInput ariaLabel="Connector width" min={1} max={12} step={0.5} value={selectedLayer.connectorWidthPx ?? 3} onCommit={(v) => updateSelectedLayer('Changed connector width', { connectorWidthPx: v })} /></div>
                      </div>
                    )}
                  </div>
                )}

                {selectedLayer.kind === 'logo' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <input
                      ref={replaceLogoRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      style={{ display: 'none' }}
                      onChange={handleReplaceLayerLogo}
                    />
                    <button
                      type="button"
                      className="m2m-btn"
                      onClick={() => replaceLogoRef.current?.click()}
                    >
                      <Upload size={13} /> Replace Graphic / Logo
                    </button>
                    {selectedLayer.logoDataUrl && <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', padding: '9px', background: 'var(--m2m-bg-inset)', borderRadius: 'var(--m2m-radius-sm)' }}><span className="m2m-label">LOGO DNA TRACE</span><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '7px' }}><select className="m2m-select" aria-label="Trace Mode" value={logoTraceMode} onChange={(e) => setLogoTraceMode(e.target.value as 'monochrome' | 'color')}><option value="color">Color Trace</option><option value="monochrome">Monochrome</option></select><DraftNumberInput ariaLabel="Trace Colors" value={logoTraceColors} min={2} max={12} step={1} onCommit={setLogoTraceColors} /></div><label className="m2m-label">Fidelity · {Math.round(logoTraceFidelity * 100)}%</label><input type="range" min={0.2} max={1} step={0.05} value={logoTraceFidelity} onChange={(e) => setLogoTraceFidelity(Number(e.target.value))} /><label className="m2m-check"><input type="checkbox" checked={logoTraceIsolate} onChange={(e) => setLogoTraceIsolate(e.target.checked)} /> Isolate corner-connected background</label><button type="button" className="m2m-btn m2m-btn-primary" disabled={logoTraceBusy} onClick={() => void handleTraceSelectedLogo()}><Wand2 size={13} /> {logoTraceBusy ? 'Tracing Logo DNA…' : 'Trace to Editable Vectors'}</button></div>}
                    {logoTraceError && <div style={{ color: 'var(--m2m-danger)', fontSize: '11px' }}>{logoTraceError}</div>}
                    {traceableV2 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', padding: '9px', background: 'var(--m2m-bg-inset)', borderRadius: 'var(--m2m-radius-sm)' }}>
                        <span className="m2m-label">VECTOR TRACE V2 · 100% CLIENT-SIDE</span>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '7px' }}>
                          <select className="m2m-select" aria-label="Trace Mode" value={traceV2Mode} onChange={(e) => setTraceV2Mode(e.target.value as 'celArt' | 'logo' | 'silhouette')}>
                            <option value="celArt">Illustration / Cel-Art</option>
                            <option value="logo">Logo / Brand Mark</option>
                            <option value="silhouette">Silhouette</option>
                          </select>
                          <DraftNumberInput ariaLabel="Max Colors" value={traceV2Colors} min={2} max={16} step={1} onCommit={setTraceV2Colors} />
                        </div>
                        <label className="m2m-label">Curve Fidelity · {traceV2Fidelity}%</label>
                        <input type="range" min={0} max={100} step={5} value={traceV2Fidelity} onChange={(e) => setTraceV2Fidelity(Number(e.target.value))} />
                        <button type="button" className="m2m-btn m2m-btn-primary" disabled={traceV2Busy} onClick={() => void handleRunTraceV2()}>
                          <Wand2 size={13} /> {traceV2Busy ? 'Tracing in Worker…' : traceV2 ? 'Re-trace' : 'Trace to Vectors'}
                        </button>
                        {traceV2 && finalTraceV2 && (
                          <>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '11px', color: 'var(--m2m-text-dim)' }}>
                              <strong style={{ color: 'var(--m2m-accent)' }}>{Math.round(finalTraceV2.score.composite * 100)}% honest match</strong>
                              <span>{finalTraceV2.layers.length} layers</span>
                              <span>{finalTraceV2.stats.nodeCount} nodes</span>
                              <span>{finalTraceV2.stats.curveCount} curves</span>
                              <span>{finalTraceV2.mode}</span>
                            </div>
                            <div style={{ position: 'relative', width: '100%' }}>
                              <canvas ref={traceV2WipeRef} style={{ width: '100%', borderRadius: 'var(--m2m-radius-sm)', display: 'block', imageRendering: 'auto' }} aria-label="Split wipe preview" />
                              <div aria-hidden style={{ position: 'absolute', top: 0, bottom: 0, left: `${traceV2Split * 100}%`, width: '2px', marginLeft: '-1px', background: 'var(--m2m-text)', pointerEvents: 'none' }} />
                            </div>
                            <input type="range" min={0} max={1} step={0.01} value={traceV2Split} onChange={(e) => setTraceV2Split(Number(e.target.value))} aria-label="Split wipe position" />
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', alignItems: 'center' }}>
                              {finalTraceV2.palette.map((color) => {
                                const excluded = traceV2Exclude.includes(color);
                                return (
                                  <span key={color} title={color} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', padding: '2px 5px', borderRadius: '999px', background: 'var(--m2m-bg-elevated)', fontSize: '10px', opacity: excluded ? 0.4 : 1, textDecoration: excluded ? 'line-through' : 'none' }}>
                                    <input
                                      type="color"
                                      value={color}
                                      aria-label={`Edit ${color}`}
                                      style={{ width: 16, height: 16, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
                                      onChange={(e) => setTraceV2Recolors((prev) => ({ ...prev, [color]: e.target.value.toUpperCase() }))}
                                    />
                                    <button type="button" onClick={() => setTraceV2Exclude((prev) => (prev.includes(color) ? prev.filter((c) => c !== color) : [...prev, color]))} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', font: 'inherit' }} aria-label={`Exclude ${color}`}>
                                      {color}
                                    </button>
                                    <select
                                      className="m2m-select"
                                      aria-label={`Merge ${color} into`}
                                      value={traceV2Merges[color] ?? ''}
                                      onChange={(e) => {
                                        const to = e.target.value;
                                        setTraceV2Merges((prev) => {
                                          const next = { ...prev };
                                          if (to) next[color] = to;
                                          else delete next[color];
                                          return next;
                                        });
                                      }}
                                      style={{ width: 46, padding: '0 2px', fontSize: '10px' }}
                                    >
                                      <option value="">merge…</option>
                                      {finalTraceV2.palette.filter((other) => other !== color).map((other) => (
                                        <option key={other} value={other}>{other}</option>
                                      ))}
                                    </select>
                                  </span>
                                );
                              })}
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '7px' }}>
                              <button type="button" className="m2m-btn m2m-btn-primary" disabled={traceV2Busy} onClick={handleApplyTraceV2}>Apply Trace</button>
                              <button type="button" className="m2m-btn" disabled={traceV2Busy} onClick={handleDiscardTraceV2}>Discard</button>
                            </div>
                          </>
                        )}
                        <button type="button" className="m2m-btn" onClick={() => setTraceV2Advanced((v) => !v)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                          {traceV2Advanced ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Advanced
                        </button>
                        {traceV2Advanced && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                            <label className="m2m-label">Background</label>
                            <select className="m2m-select" aria-label="Background Mode" value={traceV2BgMode} onChange={(e) => setTraceV2BgMode(e.target.value as 'autoGradient' | 'alpha' | 'keepAsLayer' | 'none')}>
                              <option value="autoGradient">Auto-detect gradient</option>
                              <option value="alpha">Transparent (alpha)</option>
                              <option value="keepAsLayer">Keep as layer</option>
                              <option value="none">None (flat)</option>
                            </select>
                            <label className="m2m-check"><input type="checkbox" checked={traceV2FitGradients} onChange={(e) => setTraceV2FitGradients(e.target.checked)} /> Fit per-region gradients</label>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '7px' }}>
                              <select className="m2m-select" aria-label="Curve Style" value={traceV2CurveStyle} onChange={(e) => setTraceV2CurveStyle(e.target.value as 'adaptive' | 'polyline')}>
                                <option value="adaptive">Adaptive cubic</option>
                                <option value="polyline">Polyline</option>
                              </select>
                              <DraftNumberInput ariaLabel="Corner Threshold °" value={traceV2Corner} min={90} max={165} step={1} onCommit={setTraceV2Corner} />
                            </div>
                            <label className="m2m-label">Stacking</label>
                            <select className="m2m-select" aria-label="Stacking Mode" value={traceV2Stacking} onChange={(e) => setTraceV2Stacking(e.target.value as 'paintersOverlap' | 'cutout')}>
                              <option value="paintersOverlap">Painters overlap (under-trap bleed)</option>
                              <option value="cutout">Cutout (exact seams)</option>
                            </select>
                            <label className="m2m-label">Despeckle · {traceV2Despeckle}</label>
                            <input type="range" min={0} max={100} step={5} value={traceV2Despeckle} onChange={(e) => setTraceV2Despeckle(Number(e.target.value))} />
                            <label className="m2m-check"><input type="checkbox" checked={traceV2HideSource} onChange={(e) => setTraceV2HideSource(e.target.checked)} /> Keep raster hidden after apply</label>
                          </div>
                        )}
                        {traceV2Error && <div style={{ color: 'var(--m2m-danger)', fontSize: '11px' }}>{traceV2Error}</div>}
                        {!traceV2Error && finalTraceV2?.diagnostics?.length ? (
                          <div style={{ color: 'var(--m2m-text-muted, var(--m2m-text))', fontSize: '11px' }}>{finalTraceV2.diagnostics.join(' ')}</div>
                        ) : null}
                      </div>
                    )}
                    <div>
                      <label className="m2m-label">Optional Caption</label>
                      <input
                        className="m2m-input"
                        value={selectedLayer.logoCaption ?? ''}
                        onChange={(e) => updateSelectedLayer('Updated logo caption', { logoCaption: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                {selectedLayer.kind === 'model3d' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
                    <p style={{ margin: 0, color: 'var(--m2m-text-secondary)', fontSize: 'var(--m2m-font-md)', lineHeight: 1.5 }}>
                      {selectedLayer.assembly3d === 'CustomGlb'
                        ? (selectedLayer.glbDataUrl ? 'Using a human-uploaded GLB. Procedural primitives and swarms remain fully editable.' : 'Upload a self-contained GLB supplied by a human.')
                        : selectedLayer.assembly3d === 'VoxelSwarm3D'
                        ? 'A deterministic, instanced voxel swarm. Formation, count, palette, target and progress are editable and render in stage and export.'
                        : selectedLayer.assembly3d === 'Group3D'
                        ? `Multi-part 3D assembly (${selectedLayer.parts3d?.length ?? 0} procedural parts + radial/oscillate animation). Edit part colors, glow, and motion below.`
                        : selectedLayer.assembly3d === 'ShaderStage3D'
                        ? 'GLSL ShaderStage3D surface synced to stage time and audio.'
                        : selectedLayer.assembly3d === 'ParametricScript3D'
                        ? 'Parametric geometry compiled in the Worker — named parts target glbNodeOverrides; Pre-Flight below.'
                        : `Procedural ${selectedLayer.assembly3d ?? '3D'} object. Material, surface, and 3D transforms are editable and render in stage and export.`}
                    </p>
                    {selectedLayer.assembly3d === 'ParametricScript3D' && <ParametricPreflightCard layer={selectedLayer} />}
                    {(selectedLayer.assembly3d === 'Group3D' || selectedLayer.assembly3d === 'CustomGlb' || selectedLayer.assembly3d === 'ParametricScript3D' || Boolean(selectedLayer.thingInstance)) && (
                      <div
                        data-testid="explode-progress-panel"
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                          padding: '9px',
                          background: 'var(--m2m-bg-inset)',
                          borderRadius: 'var(--m2m-radius-sm)',
                          border: '1px solid var(--m2m-border-subtle)',
                          maxWidth: '100%',
                        }}
                      >
                        <span className="m2m-label">EXPLODE PROGRESS · {Math.round((selectedLayer.explodeProgress ?? 0) * 100)}%</span>
                        <input
                          aria-label="Explode progress"
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          value={selectedLayer.explodeProgress ?? 0}
                          onChange={(e) => updateSelectedLayer('Set explode progress', { explodeProgress: Number(e.target.value) })}
                          style={{ width: '100%' }}
                        />
                        <button
                          type="button"
                          className="m2m-btn m2m-btn-ghost"
                          disabled={(selectedLayer.motionKeyframes ?? []).some((key) => key.channel === 'explodeProgress')}
                          title="Add explodeProgress 0 to 1 keyframes across this beat"
                          onClick={() => {
                            const base = selectedLayer.motionKeyframes ?? [];
                            const stamp = `${selectedLayer.id}-${base.length}`;
                            const endSec = Math.min(30, Math.max(2, (selectedBeat?.durationSec ?? 8) * 0.8));
                            updateSelectedLayer('Keyframed explode 0 to 1', {
                              explodeProgress: 0,
                              motionKeyframes: [
                                ...base,
                                { id: `explode-${stamp}-0`, timeSec: 0, channel: 'explodeProgress', value: 0, easing: 'easeInOut' },
                                { id: `explode-${stamp}-1`, timeSec: endSec, channel: 'explodeProgress', value: 1, easing: 'easeInOut' },
                              ],
                            });
                          }}
                        >
                          + Keyframe 0 to 1
                        </button>
                        {(selectedLayer.motionKeyframes ?? []).some((key) => key.channel === 'explodeProgress') && (
                          <span className="m2m-mono" style={{ fontSize: '10px', opacity: 0.72 }}>
                            explodeProgress keyframed (edit in Raw JSON or motion panel)
                          </span>
                        )}
                      </div>
                    )}
                    {selectedLayer.assembly3d === 'CustomGlb' && <>
                    <input
                      ref={replaceGlbRef}
                      type="file"
                      accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
                          if (!dataUrl) return;
                          updateSelectedLayer(`Loaded custom 3D model "${file.name}"`, {
                            assembly3d: 'CustomGlb',
                            glbDataUrl: dataUrl,
                            name: file.name.slice(0, 24),
                          });
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                    <button
                      type="button"
                      className="m2m-btn"
                      onClick={() => replaceGlbRef.current?.click()}
                    >
                      <Upload size={13} /> Upload / Replace .glb 3D Model
                    </button>
                    {selectedLayer.glbDataUrl && (
                      <GlbSceneTree layer={selectedLayer} updateLayer={updateSelectedLayer} bindTarget={bindGlbCameraTarget} hasBeat={doc.beats.length > 0} />
                    )}
                    </>}

                    {selectedLayer.assembly3d !== 'CustomGlb' && <>
                      <div>
                        <label className="m2m-label">3D Material</label>
                        <select className="m2m-select" value={selectedLayer.material3d} onChange={(e) => updateSelectedLayer('Changed procedural 3D material', { material3d: e.target.value as typeof selectedLayer.material3d })}>
                          {material3dPresetSchema.options.map((preset) => <option key={preset} value={preset}>{preset.replace(/([A-Z])/g, ' $1').replace(/^./, (v) => v.toUpperCase())}</option>)}
                        </select>
                      </div>
                      <div
                        data-testid="pbr-physical-panel"
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '7px',
                          padding: '9px',
                          background: 'var(--m2m-bg-inset)',
                          borderRadius: 'var(--m2m-radius-sm)',
                          border: '1px solid var(--m2m-border-subtle)',
                          maxWidth: '100%',
                        }}
                      >
                        <span className="m2m-label">PBR · MESHPHYSICALMATERIAL</span>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '7px' }}>
                          {([
                            { key: 'anisotropy', label: 'Anisotropy', min: 0, max: 1, step: 0.05 },
                            { key: 'ior', label: 'IOR', min: 1, max: 2.5, step: 0.01 },
                            { key: 'thickness', label: 'Thickness', min: 0, max: 5, step: 0.1 },
                            { key: 'dispersion', label: 'Dispersion', min: 0, max: 1, step: 0.05 },
                          ] as const).map((row) => (
                            <div key={row.key}>
                              <label className="m2m-label">
                                {row.label} · {Number(selectedLayer.pbr?.[row.key] ?? 0).toFixed(2)}
                              </label>
                              <input
                                aria-label={`PBR ${row.label}`}
                                type="range"
                                min={row.min}
                                max={row.max}
                                step={row.step}
                                value={selectedLayer.pbr?.[row.key] ?? row.min}
                                onChange={(e) => updateSelectedLayer(`Changed PBR ${row.label}`, { pbr: { ...(selectedLayer.pbr ?? {}), [row.key]: Number(e.target.value) } })}
                                style={{ width: '100%' }}
                              />
                            </div>
                          ))}
                          <div>
                            <label className="m2m-label">Attenuation color</label>
                            <input
                              aria-label="PBR attenuation color"
                              type="color"
                              value={selectedLayer.pbr?.attenuationColor ?? DEFAULT_ATTENUATION_COLOR}
                              onChange={(e) => updateSelectedLayer('Changed PBR attenuation color', { pbr: { ...(selectedLayer.pbr ?? {}), attenuationColor: e.target.value } })}
                              style={{ width: '100%', height: 24, border: 'none', borderRadius: 4, cursor: 'pointer' }}
                            />
                          </div>
                        </div>
                        <span className="m2m-label">SURFACE PATTERN (machined presets)</span>
                        <select
                          className="m2m-select"
                          aria-label="Surface pattern kind"
                          value={selectedLayer.surfaceMap?.proceduralPattern?.kind ?? ''}
                          onChange={(e) => {
                            const kind = e.target.value;
                            const current = selectedLayer.surfaceMap;
                            const pattern = current?.proceduralPattern;
                            updateSelectedLayer(kind ? 'Changed surface pattern' : 'Cleared surface pattern', {
                              surfaceMap: {
                                ...(current ?? { resolution: 512 as const, bumpScale: 0.04, animated: false, fpsCap: 15 }),
                                ...(kind
                                  ? {
                                      proceduralPattern: {
                                        kind: kind as (typeof SURFACE_PATTERN_KINDS)[number],
                                        primaryColor: pattern?.primaryColor ?? DEFAULT_PATTERN_PRIMARY_COLOR,
                                        secondaryColor: pattern?.secondaryColor ?? DEFAULT_PATTERN_SECONDARY_COLOR,
                                        scale: pattern?.scale ?? 6,
                                        seed: pattern?.seed ?? 1,
                                        lineWidth: pattern?.lineWidth ?? 2.5,
                                      },
                                    }
                                  : { proceduralPattern: undefined }),
                              },
                            });
                          }}
                        >
                          <option value="">None (flat)</option>
                          {SURFACE_PATTERN_KINDS.map((pattern) => (
                            <option key={pattern} value={pattern}>
                              {pattern}
                            </option>
                          ))}
                        </select>
                        {selectedLayer.surfaceMap?.proceduralPattern && (
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 70px 70px', gap: '7px', alignItems: 'end' }}>
                            <div>
                              <label className="m2m-label">Pattern primary</label>
                              <input
                                aria-label="Pattern primary color"
                                type="color"
                                value={selectedLayer.surfaceMap.proceduralPattern.primaryColor}
                                onChange={(e) =>
                                  updateSelectedLayer('Changed pattern primary color', {
                                    surfaceMap: { ...selectedLayer.surfaceMap!, proceduralPattern: { ...selectedLayer.surfaceMap!.proceduralPattern!, primaryColor: e.target.value } },
                                  })
                                }
                                style={{ width: '100%', height: 24, border: 'none', borderRadius: 4, cursor: 'pointer' }}
                              />
                            </div>
                            <div>
                              <label className="m2m-label">Pattern secondary</label>
                              <input
                                aria-label="Pattern secondary color"
                                type="color"
                                value={selectedLayer.surfaceMap.proceduralPattern.secondaryColor}
                                onChange={(e) =>
                                  updateSelectedLayer('Changed pattern secondary color', {
                                    surfaceMap: { ...selectedLayer.surfaceMap!, proceduralPattern: { ...selectedLayer.surfaceMap!.proceduralPattern!, secondaryColor: e.target.value } },
                                  })
                                }
                                style={{ width: '100%', height: 24, border: 'none', borderRadius: 4, cursor: 'pointer' }}
                              />
                            </div>
                            <div>
                              <label className="m2m-label">Scale</label>
                              <input
                                aria-label="Pattern scale"
                                type="number"
                                min={1}
                                max={32}
                                step={1}
                                value={selectedLayer.surfaceMap.proceduralPattern.scale}
                                onChange={(e) => {
                                  const scale = Number(e.target.value);
                                  if (!Number.isFinite(scale)) return;
                                  updateSelectedLayer('Changed pattern scale', {
                                    surfaceMap: { ...selectedLayer.surfaceMap!, proceduralPattern: { ...selectedLayer.surfaceMap!.proceduralPattern!, scale: Math.min(32, Math.max(1, Math.round(scale))) } },
                                  });
                                }}
                                style={{ width: '100%' }}
                              />
                            </div>
                            <div>
                              <label className="m2m-label">Seed</label>
                              <input
                                aria-label="Pattern seed"
                                type="number"
                                min={0}
                                max={9999}
                                step={1}
                                value={selectedLayer.surfaceMap.proceduralPattern.seed}
                                onChange={(e) => {
                                  const seed = Number(e.target.value);
                                  if (!Number.isFinite(seed)) return;
                                  updateSelectedLayer('Changed pattern seed', {
                                    surfaceMap: { ...selectedLayer.surfaceMap!, proceduralPattern: { ...selectedLayer.surfaceMap!.proceduralPattern!, seed: Math.min(9999, Math.max(0, Math.round(seed))) } },
                                  });
                                }}
                                style={{ width: '100%' }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                      {selectedLayer.assembly3d === 'Primitive3D' && <>
                        <div>
                          <label className="m2m-label">Primitive Shape</label>
                          <select className="m2m-select" value={selectedLayer.primitiveShape} onChange={(e) => updateSelectedLayer('Changed primitive shape', { primitiveShape: e.target.value as typeof selectedLayer.primitiveShape })}>
                            {primitive3dShapeSchema.options.map((shape) => <option key={shape} value={shape}>{shape === 'roundedCube' ? 'Rounded Cube' : shape[0].toUpperCase() + shape.slice(1)}</option>)}
                          </select>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', alignItems: 'end' }}>
                          <div><label className="m2m-label">Surface Color</label><input type="color" aria-label="3D primitive color" value={selectedLayer.primitiveColor} onChange={(e) => updateSelectedLayer('Changed primitive surface color', { primitiveColor: e.target.value })} style={{ width: '100%', height: '32px', border: 'none', borderRadius: '6px' }} /></div>
                          <div><label className="m2m-label">Bevel Radius</label><DraftNumberInput ariaLabel="Primitive bevel radius" min={0} max={0.6} step={0.01} value={selectedLayer.bevelRadius} onCommit={(value) => updateSelectedLayer('Adjusted primitive bevel', { bevelRadius: value })} /></div>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                          <div><label className="m2m-label">Emissive Color</label><input type="color" aria-label="Primitive emissive color" value={selectedLayer.emissiveColor} onChange={(e) => updateSelectedLayer('Changed primitive emissive color', { emissiveColor: e.target.value })} style={{ width: '100%', height: '32px', border: 'none', borderRadius: '6px' }} /></div>
                          <div><label className="m2m-label">Glow · {selectedLayer.emissiveIntensity.toFixed(2)}</label><input aria-label="Primitive emissive intensity" type="range" min={0} max={2} step={0.05} value={selectedLayer.emissiveIntensity} onChange={(e) => updateSelectedLayer('Adjusted primitive glow', { emissiveIntensity: Number(e.target.value) })} style={{ width: '100%' }} /></div>
                        </div>
                        <div><label className="m2m-label">Glass Transmission · {Math.round(selectedLayer.transmission * 100)}%</label><input aria-label="Primitive transmission" type="range" min={0} max={1} step={0.05} value={selectedLayer.transmission} onChange={(e) => updateSelectedLayer('Adjusted primitive transmission', { transmission: Number(e.target.value) })} style={{ width: '100%' }} /></div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', padding: '9px', background: 'var(--m2m-bg-inset)', borderRadius: 'var(--m2m-radius-sm)' }}>
                          <span className="m2m-label">FACE DECAL</span>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '7px' }}>
                            <select className="m2m-select" aria-label="Decal face" value={decalFace} onChange={(e) => setDecalFace(e.target.value as typeof decalFace)}>{primitive3dFaceSchema.options.map((face) => <option key={face} value={face}>{face[0].toUpperCase() + face.slice(1)}</option>)}</select>
                            <select className="m2m-select" aria-label="Decal type" value={selectedLayer.faceDecals[decalFace]?.kind ?? 'text'} onChange={(e) => {
                              const kind = e.target.value as 'text' | 'icon';
                              const old = selectedLayer.faceDecals[decalFace];
                              updateActiveFaceDecal(kind === 'icon'
                                ? { kind, iconSlug: 'lucide:sparkles', text: undefined, color: old?.color ?? DEFAULT_FACE_DECAL_COLOR, scale: old?.scale ?? 0.58 }
                                : { kind, text: 'M2M', iconSlug: undefined, color: old?.color ?? DEFAULT_FACE_DECAL_COLOR, scale: old?.scale ?? 0.58 });
                            }}><option value="text">Text</option><option value="icon">Icon</option></select>
                          </div>
                          {selectedLayer.faceDecals[decalFace]?.kind === 'icon' ? <select className="m2m-select" aria-label="Decal icon" value={selectedLayer.faceDecals[decalFace]?.iconSlug ?? 'lucide:sparkles'} onChange={(e) => updateActiveFaceDecal({ iconSlug: e.target.value as NonNullable<Primitive3DFaceDecal['iconSlug']> })}>{primitive3dIconSlugSchema.options.map((icon) => <option key={icon} value={icon}>{icon}</option>)}</select> : <DecalTextInput key={`${selectedLayer.id}-${decalFace}`} value={selectedLayer.faceDecals[decalFace]?.text ?? ''} onCommit={(text) => updateActiveFaceDecal({ kind: 'text', text })} />}
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', alignItems: 'end' }}>
                            <div><label className="m2m-label">Decal Color</label><input type="color" aria-label="Decal color" value={selectedLayer.faceDecals[decalFace]?.color ?? DEFAULT_FACE_DECAL_COLOR} onChange={(e) => updateActiveFaceDecal({ color: e.target.value })} style={{ width: '100%', height: '30px', border: 'none', borderRadius: '6px' }} /></div>
                            <div><label className="m2m-label">Decal Scale · {(selectedLayer.faceDecals[decalFace]?.scale ?? 0.58).toFixed(2)}</label><input aria-label="Decal scale" type="range" min={0.1} max={0.9} step={0.05} value={selectedLayer.faceDecals[decalFace]?.scale ?? 0.58} onChange={(e) => updateActiveFaceDecal({ scale: Number(e.target.value) })} style={{ width: '100%' }} /></div>
                          </div>
                          <label className="m2m-check"><input type="checkbox" checked={Boolean(selectedLayer.faceDecals[decalFace]?.backgroundColor)} onChange={(e) => updateActiveFaceDecal({ backgroundColor: e.target.checked ? DEFAULT_FACE_DECAL_BACKGROUND_COLOR : undefined })} /> Add decal background plate</label>
                          {selectedLayer.faceDecals[decalFace]?.backgroundColor && <input type="color" aria-label="Decal background color" value={selectedLayer.faceDecals[decalFace]?.backgroundColor ?? DEFAULT_FACE_DECAL_BACKGROUND_COLOR} onChange={(e) => updateActiveFaceDecal({ backgroundColor: e.target.value })} style={{ width: '100%', height: '30px', border: 'none', borderRadius: '6px' }} />}
                          <button type="button" className="m2m-btn" disabled={!selectedLayer.faceDecals[decalFace]} onClick={() => { const faceDecals = { ...selectedLayer.faceDecals }; delete faceDecals[decalFace]; updateSelectedLayer(`Removed ${decalFace} face decal`, { faceDecals }); }}>Remove this face decal</button>
                        </div>
                      </>}
                      {selectedLayer.assembly3d === 'VoxelSwarm3D' && <>
                        <div><label className="m2m-label">Formation</label><select className="m2m-select" value={selectedLayer.swarmFormation} onChange={(e) => updateSelectedLayer('Changed swarm formation', { swarmFormation: e.target.value as typeof selectedLayer.swarmFormation })}><option value="wave">Wave</option><option value="vortex">Vortex</option><option value="grid">Grid</option><option value="sphere">Sphere</option><option value="explode">Explode</option><option value="coalesceToTarget">Coalesce to Target</option></select></div>
                        <div><label className="m2m-label">Target Shape</label><select className="m2m-select" value={selectedLayer.swarmTargetShape} onChange={(e) => updateSelectedLayer('Changed swarm target shape', { swarmTargetShape: e.target.value as typeof selectedLayer.swarmTargetShape })}>{primitive3dShapeSchema.options.map((shape) => <option key={shape} value={shape}>{shape === 'roundedCube' ? 'Rounded Cube' : shape[0].toUpperCase() + shape.slice(1)}</option>)}</select></div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                          <div><label className="m2m-label">Particle Count</label><DraftNumberInput ariaLabel="Swarm particle count" min={1} max={300} step={1} value={selectedLayer.particleCount} onCommit={(value) => updateSelectedLayer('Changed swarm count', { particleCount: Math.round(value) })} /></div>
                          <div><label className="m2m-label">Voxel Shape</label><select className="m2m-select" value={selectedLayer.particleShape3d} onChange={(e) => updateSelectedLayer('Changed swarm voxel shape', { particleShape3d: e.target.value as typeof selectedLayer.particleShape3d })}><option value="cube">Cube</option><option value="sphere">Sphere</option><option value="coin">Coin</option></select></div>
                        </div>
                        <div><label className="m2m-label">Formation Progress · {Math.round(selectedLayer.formationProgress * 100)}%</label><input aria-label="Formation progress" type="range" min={0} max={1} step={0.01} value={selectedLayer.formationProgress} onChange={(e) => updateSelectedLayer('Adjusted swarm formation progress', { formationProgress: Number(e.target.value) })} style={{ width: '100%' }} /></div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>{[0, 1].map((index) => <div key={index}><label className="m2m-label">Palette {index + 1}</label><input aria-label={`Swarm palette ${index + 1}`} type="color" value={selectedLayer.particlePalette[index] ?? selectedLayer.particlePalette[0] ?? DEFAULT_VOXEL_PARTICLE_PALETTE[0]} onChange={(e) => { const particlePalette = [...selectedLayer.particlePalette]; particlePalette[index] = e.target.value; updateSelectedLayer('Changed swarm palette', { particlePalette }); }} style={{ width: '100%', height: '30px', border: 'none', borderRadius: '6px' }} /></div>)}</div>
                      </>}
                      {selectedLayer.assembly3d === 'ShaderStage3D' && (
                        <div data-testid="pro-shader-stage-section" style={{ display: 'flex', flexDirection: 'column', gap: '7px', padding: '9px', background: 'var(--m2m-bg-inset)', borderRadius: 'var(--m2m-radius-sm)' }}>
                          <span className="m2m-label">GLSL SHADER STAGE</span>
                          <div>
                            <label className="m2m-label">Shader Preset</label>
                            <select className="m2m-select" value={selectedLayer.shaderPreset ?? 'liquidChrome'} onChange={(e) => updateSelectedLayer('Changed 3D shader preset', { shaderPreset: e.target.value as typeof selectedLayer.shaderPreset })}>
                              {(['liquidChrome', 'liquidGlass', 'volumetricAurora', 'flutedGlass', 'causticsField', 'sdfMetaballs', 'particleRibbon', 'custom'] as const).map((p) => (
                                <option key={p} value={p}>{p}</option>
                              ))}
                            </select>
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                            <div>
                              <label className="m2m-label">Intensity · {(selectedLayer.shaderIntensity ?? 1).toFixed(2)}</label>
                              <input type="range" min={0} max={2} step={0.05} value={selectedLayer.shaderIntensity ?? 1} onChange={(e) => updateSelectedLayer('Adjusted shader intensity', { shaderIntensity: Number(e.target.value) })} style={{ width: '100%' }} />
                            </div>
                            <div>
                              <label className="m2m-label">Speed · {(selectedLayer.shaderSpeed ?? 1).toFixed(2)}</label>
                              <input type="range" min={0} max={3} step={0.05} value={selectedLayer.shaderSpeed ?? 1} onChange={(e) => updateSelectedLayer('Adjusted shader speed', { shaderSpeed: Number(e.target.value) })} style={{ width: '100%' }} />
                            </div>
                          </div>
                        </div>
                      )}
                      {(selectedLayer.assembly3d === 'Group3D' || (selectedLayer.parts3d && selectedLayer.parts3d.length > 0)) && selectedLayer.parts3d && selectedLayer.parts3d.length > 0 && (
                        <div
                          data-testid="part-tree-inspector"
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '6px',
                            padding: '9px',
                            background: 'var(--m2m-bg-inset)',
                            borderRadius: 'var(--m2m-radius-sm)',
                            border: '1px solid var(--m2m-border-subtle)',
                          }}
                        >
                          <button
                            type="button"
                            className="m2m-btn m2m-btn-ghost"
                            aria-expanded={partTreeExpanded}
                            onClick={() => setPartTreeExpanded((prev) => !prev)}
                            style={{
                              width: '100%',
                              justifyContent: 'space-between',
                              padding: '2px 0',
                              fontSize: 'var(--m2m-font-sm)',
                              fontWeight: 700,
                              letterSpacing: '0.05em',
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                              {partTreeExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                              3D PART TREE ({selectedLayer.parts3d.length})
                            </span>
                            <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-xs)', color: 'var(--m2m-text-secondary)' }}>
                              {partTreeExpanded ? 'HIDE' : 'EXPAND'}
                            </span>
                          </button>
                          {partTreeExpanded && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '260px', overflowY: 'auto' }}>
                              {selectedLayer.parts3d.map((part, pIdx) => {
                                const partOpacity = part.opacity ?? 1;
                                const isVisible = partOpacity > 0.001;
                                return (
                                  <div
                                    key={part.id}
                                    data-testid={`part-tree-row-${part.id}`}
                                    style={{
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '5px',
                                      padding: '6px 8px',
                                      marginLeft: part.parentPartId ? '12px' : 0,
                                      background: 'var(--m2m-bg-panel)',
                                      borderRadius: '6px',
                                      border: '1px solid var(--m2m-border-subtle)',
                                      opacity: isVisible ? 1 : 0.58,
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                                        <span style={{ fontSize: '11px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                          {part.parentPartId ? `↳ ${part.id}` : part.id}
                                        </span>
                                        {part.oscillate && (
                                          <span
                                            className="m2m-badge m2m-mono"
                                            style={{ fontSize: '9px', padding: '1px 5px', color: 'var(--m2m-text-brand)' }}
                                          >
                                            Oscillate {part.oscillate.speed ?? 1}Hz
                                          </span>
                                        )}
                                      </div>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                                        <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-xs)', color: 'var(--m2m-text-secondary)' }}>
                                          {part.kind ?? 'Primitive3D'}{part.primitiveShape ? ` · ${part.primitiveShape}` : ''}{part.radialArray ? ` ×${part.radialArray.count}` : ''}
                                        </span>
                                        <button
                                          type="button"
                                          className="m2m-icon-btn"
                                          aria-label={`${isVisible ? 'Hide' : 'Show'} part ${part.id}`}
                                          title={isVisible ? 'Hide part' : 'Show part'}
                                          onClick={() => {
                                            const nextParts = selectedLayer.parts3d!.map((p, i) =>
                                              i === pIdx ? { ...p, opacity: isVisible ? 0 : 1 } : p
                                            );
                                            updateSelectedLayer(`${isVisible ? 'Hid' : 'Showed'} 3D part ${part.id}`, { parts3d: nextParts });
                                          }}
                                          style={{ width: '22px', height: '22px' }}
                                        >
                                          {isVisible ? <Eye size={12} /> : <EyeOff size={12} />}
                                        </button>
                                      </div>
                                    </div>
                                    <div style={{ display: 'grid', gridTemplateColumns: '38px 1fr', gap: '8px', alignItems: 'center' }}>
                                      <input
                                        type="color"
                                        aria-label={`Part ${part.id} color`}
                                        value={part.primitiveColor ?? DEFAULT_FACE_DECAL_COLOR}
                                        onChange={(e) => {
                                          const nextParts = selectedLayer.parts3d!.map((p, i) => (i === pIdx ? { ...p, primitiveColor: e.target.value } : p));
                                          updateSelectedLayer(`Changed ${part.id} color`, { parts3d: nextParts });
                                        }}
                                        style={{ width: '100%', height: '24px', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                                      />
                                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'var(--m2m-text-secondary)' }}>
                                          <span>Opacity</span>
                                          <span className="m2m-mono">{Math.round(partOpacity * 100)}%</span>
                                        </div>
                                        <input
                                          type="range"
                                          aria-label={`Part ${part.id} opacity`}
                                          min={0}
                                          max={1}
                                          step={0.05}
                                          value={partOpacity}
                                          onChange={(e) => {
                                            const nextParts = selectedLayer.parts3d!.map((p, i) => (i === pIdx ? { ...p, opacity: Number(e.target.value) } : p));
                                            updateSelectedLayer(`Adjusted ${part.id} opacity`, { parts3d: nextParts });
                                          }}
                                          style={{ width: '100%' }}
                                        />
                                        {proMode && (
                                          <>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'var(--m2m-text-secondary)' }}>
                                              <span>
                                                Glow
                                                {part.spinSpeed ? ' · Spin' : ''}
                                              </span>
                                              <span className="m2m-mono">{(part.emissiveIntensity ?? 0).toFixed(2)}</span>
                                            </div>
                                            <input
                                              type="range"
                                              aria-label={`Part ${part.id} glow`}
                                              min={0}
                                              max={2}
                                              step={0.05}
                                              value={part.emissiveIntensity ?? 0}
                                              onChange={(e) => {
                                                const nextParts = selectedLayer.parts3d!.map((p, i) => (i === pIdx ? { ...p, emissiveIntensity: Number(e.target.value) } : p));
                                                updateSelectedLayer(`Adjusted ${part.id} glow`, { parts3d: nextParts });
                                              }}
                                              style={{ width: '100%' }}
                                            />
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </>}

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      {[
                        { key: 'rot3dX' as const, label: '3D Tilt X (°)', min: -90, max: 90, step: 2, val: selectedLayer.rot3dX },
                        { key: 'rot3dY' as const, label: '3D Orbit Y (°)', min: -180, max: 180, step: 4, val: selectedLayer.rot3dY },
                        { key: 'spinSpeed' as const, label: 'Turntable Spin', min: -3, max: 3, step: 0.1, val: selectedLayer.spinSpeed },
                      ].map((control) => (
                        <div key={control.key}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                            <span style={{ color: 'var(--m2m-text-secondary)' }}>{control.label}</span>
                            <span className="m2m-mono">{control.val}</span>
                          </div>
                          <input
                            type="range"
                            min={control.min}
                            max={control.max}
                            step={control.step}
                            value={control.val}
                            onChange={(e) => updateSelectedLayer(`Adjusted 3D ${control.key}`, { [control.key]: Number(e.target.value) })}
                            style={{ width: '100%' }}
                          />
                        </div>
                      ))}
                    </div>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: 'var(--m2m-font-md)', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={selectedLayer.castShadow3d}
                        onChange={(e) => updateSelectedLayer('Toggled uploaded GLB floor shadow', { castShadow3d: e.target.checked })}
                      />
                      Cast Studio Contact Shadow
                    </label>
                  </div>
                )}

                {selectedLayer.kind === 'rig_anchor' && (() => {
                  const rigChildren = selectedBeat.layers.filter(
                    (l) => l.kind === 'rig_part' || l.kind === 'rig_joint'
                  );
                  return (
                    <div
                      data-testid="part-tree-inspector"
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                        padding: '9px',
                        background: 'var(--m2m-bg-inset)',
                        borderRadius: 'var(--m2m-radius-sm)',
                        border: '1px solid var(--m2m-border-subtle)',
                      }}
                    >
                      <button
                        type="button"
                        className="m2m-btn m2m-btn-ghost"
                        aria-expanded={partTreeExpanded}
                        onClick={() => setPartTreeExpanded((prev) => !prev)}
                        style={{
                          width: '100%',
                          justifyContent: 'space-between',
                          padding: '2px 0',
                          fontSize: 'var(--m2m-font-sm)',
                          fontWeight: 700,
                          letterSpacing: '0.05em',
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                          {partTreeExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                          RIG PART TREE ({rigChildren.length})
                        </span>
                        <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-xs)', color: 'var(--m2m-text-secondary)' }}>
                          {selectedLayer.rig?.rigId ?? 'RIG'}
                        </span>
                      </button>
                      {partTreeExpanded && rigChildren.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '240px', overflowY: 'auto' }}>
                          {rigChildren.map((child) => {
                            const isVisible = child.opacity > 0.001;
                            return (
                              <div
                                key={child.id}
                                data-testid={`part-tree-row-${child.id}`}
                                style={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '4px',
                                  padding: '6px 8px',
                                  background: 'var(--m2m-bg-panel)',
                                  borderRadius: '6px',
                                  border: '1px solid var(--m2m-border-subtle)',
                                  opacity: isVisible ? 1 : 0.58,
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                  <button
                                    type="button"
                                    className="m2m-btn m2m-btn-ghost"
                                    onClick={() => selectLayer(child.id)}
                                    style={{ padding: 0, fontSize: '11px', fontWeight: 600 }}
                                  >
                                    {child.rigPartId ?? child.rigJointId ?? child.name}
                                  </button>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                    <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-xs)', color: 'var(--m2m-text-secondary)' }}>
                                      {child.kind}
                                    </span>
                                    <button
                                      type="button"
                                      className="m2m-icon-btn"
                                      aria-label={`${isVisible ? 'Hide' : 'Show'} rig part ${child.name}`}
                                      onClick={() =>
                                        mutateDoc('toggle_rig_part_vis', `${isVisible ? 'Hid' : 'Showed'} rig part ${child.name}`, (d) => ({
                                          ...d,
                                          beats: d.beats.map((b) =>
                                            b.id !== selectedBeat.id
                                              ? b
                                              : {
                                                  ...b,
                                                  layers: b.layers.map((l) =>
                                                    l.id === child.id ? { ...l, opacity: isVisible ? 0 : 1 } : l
                                                  ),
                                                }
                                          ),
                                        }))
                                      }
                                      style={{ width: '22px', height: '22px' }}
                                    >
                                      {isVisible ? <Eye size={12} /> : <EyeOff size={12} />}
                                    </button>
                                  </div>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '38px 1fr', gap: '8px', alignItems: 'center' }}>
                                  <input
                                    type="color"
                                    aria-label={`Rig part ${child.name} color`}
                                    value={child.customColor || doc.brandKit.accent}
                                    onChange={(e) =>
                                      mutateDoc('change_rig_part_color', `Changed ${child.name} color`, (d) => ({
                                        ...d,
                                        beats: d.beats.map((b) =>
                                          b.id !== selectedBeat.id
                                            ? b
                                            : {
                                                ...b,
                                                layers: b.layers.map((l) =>
                                                  l.id === child.id
                                                    ? { ...l, colorTone: 'custom', customColor: e.target.value }
                                                    : l
                                                ),
                                              }
                                        ),
                                      }))
                                    }
                                    style={{ width: '100%', height: '22px', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                                  />
                                  <input
                                    type="range"
                                    aria-label={`Rig part ${child.name} opacity`}
                                    min={0}
                                    max={1}
                                    step={0.05}
                                    value={child.opacity}
                                    onChange={(e) =>
                                      mutateDoc('change_rig_part_opacity', `Adjusted ${child.name} opacity`, (d) => ({
                                        ...d,
                                        beats: d.beats.map((b) =>
                                          b.id !== selectedBeat.id
                                            ? b
                                            : {
                                                ...b,
                                                layers: b.layers.map((l) =>
                                                  l.id === child.id ? { ...l, opacity: Number(e.target.value) } : l
                                                ),
                                              }
                                        ),
                                      }))
                                    }
                                    style={{ width: '100%' }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* B. COLOR, OPACITY & APPEARANCE */}
                <span className="m2m-label" style={{ marginTop: '2px' }}>
                  COLOR & OPACITY
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '8px', alignItems: 'end' }}>
                  <div>
                    <label className="m2m-label">Color / Accent Source</label>
                    <select
                      className="m2m-select"
                      value={selectedLayer.colorTone}
                      onChange={(e) =>
                        updateSelectedLayer('Changed layer color source', {
                          colorTone: e.target.value as 'primary' | 'secondary' | 'accent' | 'custom',
                          customColor: selectedLayer.customColor || doc.brandKit.accent,
                        })
                      }
                    >
                      <option value="primary">Stage Primary Ink</option>
                      <option value="accent">Brand Primary Accent</option>
                      <option value="secondary">Stage Secondary</option>
                      <option value="custom">Custom Color...</option>
                    </select>
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                      <span style={{ color: 'var(--m2m-text-secondary)' }}>Opacity</span>
                      <span className="m2m-mono">{Math.round(selectedLayer.opacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={selectedLayer.opacity}
                      onChange={(e) =>
                        updateSelectedLayer('Adjusted opacity', { opacity: Number(e.target.value) })
                      }
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>

                {selectedLayer.colorTone === 'custom' && (
                  <div>
                    <label className="m2m-label">Custom Picker</label>
                    <input
                      type="color"
                      value={selectedLayer.customColor || doc.brandKit.accent}
                      onChange={(e) =>
                        updateSelectedLayer('Picked custom layer color', { customColor: e.target.value })
                      }
                      style={{ width: '100%', height: '32px', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                    />
                  </div>
                )}

                {selectedLayer.kind === 'text' && (
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: 'var(--m2m-radius-sm)',
                      background: 'var(--m2m-bg-inset)',
                      border: '1px solid var(--m2m-border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="m2m-label" style={{ margin: 0 }}>NATIVE PILL / CARD BOX</span>
                      <label className="m2m-check" style={{ fontSize: '11px' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(selectedLayer.boxStyle)}
                          onChange={(e) =>
                            updateSelectedLayer('Toggled native text pill box', {
                              boxStyle: e.target.checked
                                ? { radiusPx: 14, paddingXMu: 1.8, paddingYMu: 0.9, borderWidthPx: 1, hugContent: true }
                                : undefined,
                            })
                          }
                        />
                        Enable
                      </label>
                    </div>
                    {selectedLayer.boxStyle && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                        <label className="m2m-label">Radius (px)
                          <input className="m2m-input" type="number" min={0} max={999} value={selectedLayer.boxStyle.radiusPx ?? 12} onChange={(e) => updateSelectedLayer('Edited pill radius', { boxStyle: { ...selectedLayer.boxStyle, radiusPx: Math.max(0, Math.min(999, Number(e.target.value) || 0)) } })} />
                        </label>
                        <label className="m2m-label">Blur (px)
                          <input className="m2m-input" type="number" min={0} max={32} value={selectedLayer.boxStyle.backdropBlurPx ?? 0} onChange={(e) => updateSelectedLayer('Edited pill blur', { boxStyle: { ...selectedLayer.boxStyle, backdropBlurPx: Math.max(0, Math.min(32, Number(e.target.value) || 0)) } })} />
                        </label>
                      </div>
                    )}
                  </div>
                )}

                {/* C. 8-POINT SIZE, POSITION & QUICK STAGE ALIGNMENT */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px' }}>
                  <span className="m2m-label" style={{ marginBottom: 0 }}>
                    SIZE & POSITION (DRAG CORNERS OR EDGES)
                  </span>
                  <div style={{ display: 'flex', gap: '3px' }}>
                    <button
                      type="button"
                      className="m2m-icon-btn"
                      style={{ width: '24px', height: '24px' }}
                      onClick={() => updateSelectedLayer('Aligned left', { x: 24 })}
                      title="Snap Left"
                    >
                      <AlignLeft size={12} />
                    </button>
                    <button
                      type="button"
                      className="m2m-icon-btn"
                      style={{ width: '24px', height: '24px' }}
                      onClick={() => updateSelectedLayer('Centered on stage', { x: 50, y: 50 })}
                      title="Snap Center (50%, 50%)"
                    >
                      <AlignCenter size={12} />
                    </button>
                    <button
                      type="button"
                      className="m2m-icon-btn"
                      style={{ width: '24px', height: '24px' }}
                      onClick={() => updateSelectedLayer('Aligned right', { x: 76 })}
                      title="Snap Right"
                    >
                      <AlignRight size={12} />
                    </button>
                  </div>
                </div>

                <label className="m2m-label">Layer role
                  <select className="m2m-select" value={selectedLayer.layerRole ?? 'content'} onChange={(e) => updateSelectedLayer('Changed layer role', { layerRole: e.target.value as NonNullable<typeof selectedLayer.layerRole> })}>
                    <option value="content">Content</option><option value="background">Background (wide)</option><option value="decoration">Decoration (wide)</option><option value="component">Component</option>
                  </select>
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  {[
                    { key: 'scale' as const, label: 'Corner Scale (×)', min: 0.35, max: 2.8, step: 0.05, val: selectedLayer.scale },
                    { key: 'widthPct' as const, label: 'Width (%)', min: 0.5, max: layerBounds?.widthMax ?? 96, step: 1, val: selectedLayer.widthPct },
                    { key: 'heightScale' as const, label: 'Height Stretch (×)', min: 0.1, max: 3, step: 0.05, val: selectedLayer.heightScale ?? 1 },
                    { key: 'rotationDeg' as const, label: 'Rotate (°)', min: -360, max: 360, step: 1, val: selectedLayer.rotationDeg },
                    { key: 'x' as const, label: 'Pos X (%)', min: layerBounds?.xMin ?? -30, max: layerBounds?.xMax ?? 130, step: 1, val: selectedLayer.x },
                    { key: 'y' as const, label: 'Pos Y (%)', min: layerBounds?.yMin ?? -30, max: layerBounds?.yMax ?? 130, step: 1, val: selectedLayer.y },
                  ].map((ctrl) => (
                    <div key={ctrl.key}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                        <span style={{ color: 'var(--m2m-text-secondary)' }}>{ctrl.label}</span>
                        <span className="m2m-mono">{ctrl.val}</span>
                      </div>
                      <input
                        type="range"
                        min={ctrl.min}
                        max={ctrl.max}
                        step={ctrl.step}
                        value={ctrl.val}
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

                {/* v0.16.0: custom anchor pivot quick grid (0.5/0.5 = legacy centre). */}
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginTop: '2px' }}>
                  <span className="m2m-label" style={{ margin: 0 }}>Anchor pivot</span>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 22px)', gap: '3px' }} role="group" aria-label="Quick anchor pivot">
                    {[0, 0.5, 1].map((ay) => [0, 0.5, 1].map((ax) => {
                      const active = Math.abs((selectedLayer.anchorX ?? 0.5) - ax) < 0.001 && Math.abs((selectedLayer.anchorY ?? 0.5) - ay) < 0.001;
                      return (
                        <button
                          key={`${ax}-${ay}`}
                          type="button"
                          className="m2m-icon-btn"
                          aria-pressed={active}
                          style={{ width: '22px', height: '22px', padding: 0, ...(active ? { outline: '2px solid var(--m2m-accent)' } : {}) }}
                          title={`Anchor pivot ${ax}, ${ay}`}
                          onClick={() => updateSelectedLayer('Set anchor pivot', { anchorX: ax, anchorY: ay })}
                        >
                          <span style={{ display: 'block', width: '5px', height: '5px', margin: 'auto', borderRadius: '50%', background: active ? 'var(--m2m-accent)' : 'currentColor' }} />
                        </button>
                      );
                    }))}
                  </div>
                  <span className="m2m-mono" style={{ fontSize: '11px' }}>{(selectedLayer.anchorX ?? 0.5).toFixed(2)}, {(selectedLayer.anchorY ?? 0.5).toFixed(2)}</span>
                </div>

                {/* D. ENTRANCE, EASING CURVES, MARQUEE / LOOP & EXIT MOTION */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px' }}>
                  <span className="m2m-label">ENTRANCE, KINETIC TEXT & EXIT MOTION</span>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button
                      type="button"
                      className="m2m-btn"
                      style={{ height: '22px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
                      onClick={() => triggerMotionPreview('layerEntrance', selectedLayer.id)}
                      title="Preview entrance animation live on canvas"
                    >
                      <Play size={10} /> In
                    </button>
                    <button
                      type="button"
                      className="m2m-btn"
                      style={{ height: '22px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
                      onClick={() => triggerMotionPreview('layerExit', selectedLayer.id)}
                      title="Preview exit animation live on canvas"
                    >
                      <Play size={10} /> Out
                    </button>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '8px' }}>
                  <div>
                    <label className="m2m-label">Entrance / Kinetic Text</label>
                    <select
                      className="m2m-select"
                      value={selectedLayer.entrance}
                      onChange={(e) =>
                        updateSelectedLayer('Changed layer entrance', {
                          entrance: e.target.value as LayerEntrance,
                        })
                      }
                    >
                      <optgroup label="Kinetic Text Transitions">
                        <option value="typewriter">Typewriter Reveal (▍)</option>
                        <option value="wordStagger">Word-by-Word Stagger</option>
                        <option value="letterWave">Letter Wave Cascade</option>
                        <option value="scrambleDecode">Cipher Scramble Decode</option>
                        <option value="highlightSweep">Highlight Marker Sweep</option>
                        <option value="wordBlurRise">Editorial Blur + Rise</option>
                        <option value="editorialMaskSlide">Editorial Mask Wipe</option>
                        <option value="marqueeScroll">Continuous Marquee Ticker</option>
                      </optgroup>
                      <optgroup label="Spatial & Physics Entrances">
                        <option value="popSpring">Pop Spring</option>
                        <option value="elasticPop">Elastic Pop (Bounce)</option>
                        <option value="scaleSnapLock">Scale Snap Lock</option>
                        <option value="focusPull">Focus Pull Blur</option>
                        <option value="slideLeft">Slide From Left</option>
                        <option value="slideRight">Slide From Right</option>
                        <option value="slideUp">Slide Up</option>
                        <option value="slideDown">Slide Down</option>
                        <option value="dropBounce">Drop & Bounce</option>
                        <option value="none">None (Instant)</option>
                      </optgroup>
                    </select>
                  </div>

                  <div>
                    <label className="m2m-label">Easing / Bounce Curve</label>
                    <select
                      className="m2m-select"
                      value={selectedLayer.easing ?? 'auto'}
                      onChange={(e) =>
                        updateSelectedLayer('Changed layer easing curve', {
                          easing: e.target.value as LayerEasing,
                        })
                      }
                    >
                      {layerEasingSchema.options.map((es) => (
                        <option key={es} value={es}>
                          {es === 'auto'
                            ? 'Auto (Preset Default)'
                            : es === 'easeOut'
                            ? 'Ease Out (Decelerate)'
                            : es === 'easeIn'
                            ? 'Ease In (Accelerate)'
                            : es === 'easeInOut'
                            ? 'Ease In-Out (S-Curve)'
                            : es === 'springGentle'
                            ? 'Gentle Spring'
                            : es === 'springBouncy'
                            ? 'Bouncy Spring'
                            : es === 'overshootSnap'
                            ? 'Overshoot Snap'
                            : es === 'elasticBounce'
                            ? 'Elastic Rubber Bounce'
                            : 'Linear'}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--m2m-font-sm)' }}>
                      <span style={{ color: 'var(--m2m-text-secondary)' }}>In Duration</span>
                      <span className="m2m-mono">{(selectedLayer.entranceDurationSec ?? 0.55).toFixed(2)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={2.5}
                      step={0.05}
                      value={selectedLayer.entranceDurationSec ?? 0.55}
                      onChange={(e) =>
                        updateSelectedLayer('Adjusted entrance duration', {
                          entranceDurationSec: Number(e.target.value),
                        })
                      }
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label className="m2m-label">Layer In (seconds)</label>
                    <DraftNumberInput
                      ariaLabel="Layer start time in seconds"
                      min={0}
                      max={Math.max(0, Math.min(selectedBeatDurationSec - 0.01, (selectedLayer.outSec ?? selectedBeatDurationSec) - 0.01))}
                      step={0.05}
                      value={selectedLayer.inSec ?? selectedLayer.delaySec}
                      onCommit={(value) =>
                        updateSelectedLayer('Adjusted layer start time', { inSec: value })
                      }
                    />
                    <div style={{ color: 'var(--m2m-text-secondary)', fontSize: 'var(--m2m-font-xs)', marginTop: '3px' }}>
                      inSec overrides legacy delaySec.
                    </div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '8px' }}>
                  <div>
                    <label className="m2m-label">Layer Out (seconds)</label>
                    {selectedLayer.outSec === undefined ? (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                        <span className="m2m-mono">Beat end · {selectedBeatDurationSec.toFixed(2)}s</span>
                        <button
                          type="button"
                          className="m2m-btn"
                          disabled={!canSetLayerOutTime}
                          onClick={() => updateSelectedLayer('Set explicit layer end time', { outSec: selectedBeatDurationSec })}
                        >
                          Set
                        </button>
                      </div>
                    ) : (
                      <>
                        <DraftNumberInput
                          ariaLabel="Layer end time in seconds"
                          min={selectedLayerStartSeconds + 0.01}
                          max={selectedBeatDurationSec}
                          step={0.01}
                          value={selectedLayer.outSec}
                          onCommit={(value) => updateSelectedLayer('Adjusted layer end time', { outSec: value })}
                        />
                        <button
                          type="button"
                          className="m2m-btn"
                          style={{ width: '100%', marginTop: '4px' }}
                          onClick={() => updateSelectedLayer('Use beat end for layer lifetime', { outSec: undefined })}
                        >
                          Use beat end
                        </button>
                      </>
                    )}
                  </div>
                  <div style={{ color: 'var(--m2m-text-secondary)', fontSize: '10px', lineHeight: 1.4, alignSelf: 'center' }}>
                    Optional end time. The layer is hidden at this exclusive boundary; its exit can play just before it.
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '8px' }}>
                  <div>
                    <label className="m2m-label">Continuous / Marquee</label>
                    <select
                      className="m2m-select"
                      value={selectedLayer.loopMotion ?? 'none'}
                      onChange={(e) =>
                        updateSelectedLayer('Changed continuous loop motion', {
                          loopMotion: e.target.value as LayerLoopMotion,
                        })
                      }
                    >
                      {layerLoopMotionSchema.options.map((lm) => (
                        <option key={lm} value={lm}>
                          {lm === 'none'
                            ? 'None (Static Hold)'
                            : lm === 'floatIdle'
                            ? 'Float Hover (Up/Down)'
                            : lm === 'pulseBreath'
                            ? 'Breathing Pulse (Scale)'
                            : lm === 'pendulumSway'
                            ? 'Pendulum Sway (Tilt)'
                            : lm === 'marqueeLeft'
                            ? 'Marquee Ticker ← Left'
                            : 'Marquee Ticker → Right'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--m2m-font-sm)', marginTop: '2px' }}>
                      <span style={{ color: 'var(--m2m-text-secondary)' }}>Loop Speed</span>
                      <span className="m2m-mono">{(selectedLayer.loopSpeed ?? 1).toFixed(1)}×</span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={3.5}
                      step={0.1}
                      value={selectedLayer.loopSpeed ?? 1}
                      onChange={(e) =>
                        updateSelectedLayer('Adjusted loop/marquee speed', {
                          loopSpeed: Number(e.target.value),
                        })
                      }
                      style={{ width: '100%', marginTop: '6px' }}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '8px' }}>
                  <div>
                    <label className="m2m-label">Exit Transition</label>
                    <select
                      className="m2m-select"
                      value={selectedLayer.exitAnimation ?? 'none'}
                      onChange={(e) =>
                        updateSelectedLayer('Changed layer exit transition', {
                          exitAnimation: e.target.value as LayerExit,
                        })
                      }
                    >
                      {layerExitSchema.options.map((ex) => (
                        <option key={ex} value={ex}>
                          {ex === 'none'
                            ? selectedBeat?.childExit && selectedBeat.childExit !== 'none'
                              ? `Inherit Beat Exit (${selectedBeat.childExit})`
                              : 'Inherit Beat (Hold Until Cut)'
                            : ex === 'fadeOut'
                            ? 'Smooth Fade Out'
                            : ex === 'slideUpOut'
                            ? 'Slide Up Out'
                            : ex === 'slideDownOut'
                            ? 'Slide Down Out'
                            : ex === 'scaleShrinkOut'
                            ? 'Scale Shrink Out'
                            : ex === 'zoomPopOut'
                            ? 'Zoom Pop Out'
                            : 'Blur Dissolve Out'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--m2m-font-sm)', marginTop: '2px' }}>
                      <span style={{ color: 'var(--m2m-text-secondary)' }}>Out Duration</span>
                      <span className="m2m-mono">{(selectedLayer.exitDurationSec ?? 0.42).toFixed(2)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={1.5}
                      step={0.05}
                      value={selectedLayer.exitDurationSec ?? 0.42}
                      onChange={(e) =>
                        updateSelectedLayer('Adjusted exit duration', {
                          exitDurationSec: Number(e.target.value),
                        })
                      }
                      style={{ width: '100%', marginTop: '6px' }}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--m2m-font-sm)' }}>
                      <span style={{ color: 'var(--m2m-text-secondary)' }}>Drift X</span>
                      <span className="m2m-mono">{selectedLayer.motionTarget?.dxPct ?? 0}%</span>
                    </div>
                    <input
                      type="range"
                      min={-25}
                      max={25}
                      step={1}
                      value={selectedLayer.motionTarget?.dxPct ?? 0}
                      onChange={(e) =>
                        updateSelectedLayer('Adjusted horizontal drift', {
                          motionTarget: {
                            dxPct: Number(e.target.value),
                            dyPct: selectedLayer.motionTarget?.dyPct ?? 0,
                            dScale: selectedLayer.motionTarget?.dScale ?? 0,
                            dRotDeg: selectedLayer.motionTarget?.dRotDeg ?? 0,
                          },
                        })
                      }
                      style={{ width: '100%' }}
                    />
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--m2m-font-sm)' }}>
                      <span style={{ color: 'var(--m2m-text-secondary)' }}>Drift Y</span>
                      <span className="m2m-mono">{selectedLayer.motionTarget?.dyPct ?? 0}%</span>
                    </div>
                    <input
                      type="range"
                      min={-25}
                      max={25}
                      step={1}
                      value={selectedLayer.motionTarget?.dyPct ?? 0}
                      onChange={(e) =>
                        updateSelectedLayer('Adjusted vertical drift', {
                          motionTarget: {
                            dxPct: selectedLayer.motionTarget?.dxPct ?? 0,
                            dyPct: Number(e.target.value),
                            dScale: selectedLayer.motionTarget?.dScale ?? 0,
                            dRotDeg: selectedLayer.motionTarget?.dRotDeg ?? 0,
                          },
                        })
                      }
                      style={{ width: '100%' }}
                    />
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--m2m-font-sm)' }}>
                      <span style={{ color: 'var(--m2m-text-secondary)' }}>Zoom Drift</span>
                      <span className="m2m-mono">{selectedLayer.motionTarget?.dScale ?? 0}</span>
                    </div>
                    <input
                      type="range"
                      min={-0.3}
                      max={0.4}
                      step={0.05}
                      value={selectedLayer.motionTarget?.dScale ?? 0}
                      onChange={(e) =>
                        updateSelectedLayer('Adjusted scale drift', {
                          motionTarget: {
                            dxPct: selectedLayer.motionTarget?.dxPct ?? 0,
                            dyPct: selectedLayer.motionTarget?.dyPct ?? 0,
                            dScale: Number(e.target.value),
                            dRotDeg: selectedLayer.motionTarget?.dRotDeg ?? 0,
                          },
                        })
                      }
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>

                {/* INDIVIDUAL ELEMENT / WIDGET SOUND FX */}
                <div
                  style={{
                    padding: '10px 11px',
                    borderRadius: 'var(--m2m-radius-md)',
                    background: 'var(--m2m-bg-inset)',
                    border: `1px solid ${
                      selectedLayer.soundCue &&
                      selectedLayer.soundCue !== 'auto' &&
                      selectedLayer.soundCue !== 'none'
                        ? 'var(--m2m-border-accent)'
                        : 'var(--m2m-border-subtle)'
                    }`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '6px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span className="m2m-label" style={{ marginBottom: 0 }}>
                      ELEMENT SOUND FX (INDIVIDUAL AUDIO)
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <button
                        type="button"
                        className="m2m-btn"
                        style={{ height: '23px', padding: '0 8px', fontSize: 'var(--m2m-font-sm)' }}
                        disabled={(selectedLayer.soundCue ?? 'auto') === 'none'}
                        onClick={() => {
                          void auditionLayerSoundCue({
                            pack: doc.audio.soundPack,
                            cue: selectedLayer.soundCue ?? 'auto',
                            layerKind: selectedLayer.kind,
                            pitch: selectedLayer.soundPitch ?? 1,
                            volume: selectedLayer.soundVolume ?? 1,
                          });
                        }}
                        title="Audition this element's individual sound cue with its Volume & Pitch"
                      >
                        <Volume2 size={11} /> Test Sound
                      </button>
                      {!forcedSection && (
                        <button
                          type="button"
                          className="m2m-btn m2m-btn-ghost"
                          style={{ height: '23px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
                          onClick={() => setInspectorTab('format')}
                          title="Open Global Audio Studio tab"
                        >
                          Audio Tab →
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="m2m-label">Widget / Element Sound Cue</label>
                    <select
                      className="m2m-select"
                      value={selectedLayer.soundCue ?? 'auto'}
                      onChange={(e) => {
                        const nextCue = e.target.value as LayerSoundCue;
                        updateSelectedLayer(`Set element sound FX to ${nextCue}`, {
                          soundCue: nextCue,
                        });
                        if (nextCue !== 'none') {
                          void auditionLayerSoundCue({
                            pack: doc.audio.soundPack,
                            cue: nextCue,
                            layerKind: selectedLayer.kind,
                            pitch: selectedLayer.soundPitch ?? 1,
                            volume: selectedLayer.soundVolume ?? 1,
                          });
                        }
                      }}
                    >
                      {layerSoundCueSchema.options.map((cueOpt) => (
                        <option key={cueOpt} value={cueOpt}>
                          {cueOpt === 'auto'
                            ? doc.audio.soundPack === 'silent'
                              ? 'Auto (Follows Global Pack — Currently OFF)'
                              : `Auto (Smart Choreographed Cue · ${doc.audio.soundPack})`
                            : cueOpt === 'none'
                            ? 'Muted / Off (No Sound on This Element)'
                            : cueOpt === 'tactileTap'
                            ? 'Tactile Studio Tap (Card / UI Pop)'
                            : cueOpt === 'glassSelect'
                            ? 'Clean Glass Select Ping'
                            : cueOpt === 'mechanicalClick'
                            ? 'Mechanical Switch / Lock Click'
                            : cueOpt === 'counterTicks'
                            ? 'Rising Counter / Metric Ticks (×4)'
                            : cueOpt === 'softWhoosh'
                            ? 'Soft Air Swipe / Entrance Whoosh'
                            : cueOpt === 'riserUp'
                            ? 'Cinematic Riser Up'
                            : cueOpt === 'dropDown'
                            ? 'Deep Settle / Drop Down'
                            : cueOpt === 'successChime'
                            ? 'Success / Celebration Chime'
                            : cueOpt === 'warningPulse'
                            ? 'Warning / Caution Pulse'
                            : 'Notification Bell Ping'}
                        </option>
                      ))}
                    </select>
                  </div>

                  {(selectedLayer.soundCue ?? 'auto') !== 'none' && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--m2m-font-sm)' }}>
                          <span style={{ color: 'var(--m2m-text-secondary)' }}>Element Vol</span>
                          <span className="m2m-mono">{Math.round((selectedLayer.soundVolume ?? 1) * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0.1}
                          max={1.5}
                          step={0.05}
                          value={selectedLayer.soundVolume ?? 1}
                          onChange={(e) =>
                            updateSelectedLayer('Adjusted element sound volume', {
                              soundVolume: Number(e.target.value),
                            })
                          }
                          style={{ width: '100%' }}
                        />
                      </div>

                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--m2m-font-sm)' }}>
                          <span style={{ color: 'var(--m2m-text-secondary)' }}>Pitch / Tone</span>
                          <span className="m2m-mono">{(selectedLayer.soundPitch ?? 1).toFixed(2)}×</span>
                        </div>
                        <input
                          type="range"
                          min={0.65}
                          max={1.45}
                          step={0.05}
                          value={selectedLayer.soundPitch ?? 1}
                          onChange={(e) =>
                            updateSelectedLayer('Adjusted element sound pitch', {
                              soundPitch: Number(e.target.value),
                            })
                          }
                          style={{ width: '100%' }}
                        />
                      </div>
                    </div>
                  )}

                  <div style={{ fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-text-muted)', lineHeight: 1.4 }}>
                    {(selectedLayer.soundCue ?? 'auto') === 'none'
                      ? 'Muted individually — this element stays silent even when a Global Sound Pack is active.'
                      : (selectedLayer.soundCue ?? 'auto') !== 'auto'
                      ? `Plays synced to +${(selectedLayer.inSec ?? selectedLayer.delaySec).toFixed(2)}s entrance in Stage preview & MP4 export (even if Global Sound Pack is OFF).`
                      : doc.audio.soundPack === 'silent'
                      ? 'Global Sound Pack is OFF. Pick a cue above to give ONLY this widget/element sound, or enable a Global Sound Pack in the Audio tab.'
                      : `Auto-synced to +${(selectedLayer.inSec ?? selectedLayer.delaySec).toFixed(2)}s using active Global Sound Pack (${doc.audio.soundPack}).`}
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {/* ===================================================================
            2. STYLE, LIVE FONTS, LIVE GROUNDS & USER BRAND KIT
           =================================================================== */}
        {activeTab === 'look' && (
          <>
            <AdvancedEngineSection tab="look" doc={doc} beat={selectedBeat ?? null} layer={selectedLayer} mutateDoc={mutateDoc} />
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
                  style={{ flex: 1, fontSize: 'var(--m2m-font-md)' }}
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
            {Object.values(doc.locks ?? {}).some(Boolean) && (
              <div style={{ padding: '8px 10px', borderRadius: 'var(--m2m-radius-sm)', background: 'var(--m2m-bg-inset)', border: '1px solid var(--m2m-border-accent)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '11px' }}>
                <span>This shared/imported project has locked style/stage properties.</span>
                <button
                  type="button"
                  className="m2m-btn m2m-btn-primary"
                  style={{ fontSize: 'var(--m2m-font-sm)', padding: '3px 8px', whiteSpace: 'nowrap' }}
                  onClick={() => mutateDoc('unlock_all', 'Unlocked all project locks', (d) => ({ ...d, locks: {} }))}
                >
                  Unlock All
                </button>
              </div>
            )}
            {doc.beats.some((b) => b.backgroundOverride?.enabled) && (
              <div style={{ padding: '8px 10px', borderRadius: 'var(--m2m-radius-sm)', background: 'var(--m2m-bg-inset)', border: '1px solid var(--m2m-border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '11px' }}>
                <span style={{ color: 'var(--m2m-text-secondary)' }}>
                  {doc.beats.filter((b) => b.backgroundOverride?.enabled).length} beat(s) have per-beat background overrides.
                </span>
                <button
                  type="button"
                  className="m2m-btn"
                  style={{ fontSize: 'var(--m2m-font-sm)', padding: '3px 8px', whiteSpace: 'nowrap' }}
                  onClick={() =>
                    mutateDoc('clear_beat_bg_overrides', 'Synced all beats to global Stage background', (d) => ({
                      ...d,
                      beats: d.beats.map((b) =>
                        b.backgroundOverride?.enabled
                          ? { ...b, backgroundOverride: { ...b.backgroundOverride, enabled: false } }
                          : b
                      ),
                    }))
                  }
                >
                  Apply Global to All Beats
                </button>
              </div>
            )}
            {Boolean(doc.background.splatBackground) && (
              <div style={{ padding: '8px 10px', borderRadius: 'var(--m2m-radius-sm)', background: 'var(--m2m-bg-inset)', border: '1px solid var(--m2m-border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '11px' }}>
                <span style={{ color: 'var(--m2m-text-secondary)' }}>3D Gaussian Splat background is active.</span>
                <button
                  type="button"
                  className="m2m-btn"
                  style={{ fontSize: 'var(--m2m-font-sm)', padding: '3px 8px', whiteSpace: 'nowrap' }}
                  onClick={() =>
                    mutateDoc('clear_splat_bg', 'Cleared 3D splat background', (d) => ({
                      ...d,
                      background: { ...d.background, splatBackground: undefined },
                    }))
                  }
                >
                  Clear 3D Splat
                </button>
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <label className="m2m-label">Stage Mood (WCAG AA)</label>
                <select
                  className="m2m-select"
                  value={selectedBeat?.backgroundOverride?.enabled ? (selectedBeat.backgroundOverride.stageMood ?? doc.background.stageMood) : doc.background.stageMood}
                  onChange={(e) => {
                    const nextMood = e.target.value as StageMood;
                    mutateDoc('change_stage_mood', `Changed stageMood to ${nextMood}`, (d) => ({
                      ...d,
                      background: { ...d.background, stageMood: nextMood },
                      beats: d.beats.map((b) =>
                        b.id === selectedBeat?.id && b.backgroundOverride?.enabled
                          ? { ...b, backgroundOverride: { ...b.backgroundOverride, stageMood: nextMood } }
                          : b
                      ),
                    }));
                  }}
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
                  value={selectedBeat?.backgroundOverride?.enabled ? (selectedBeat.backgroundOverride.family ?? doc.background.family) : doc.background.family}
                  onChange={(e) => {
                    const nextFamily = e.target.value as BackgroundFamily;
                    const firstPreset = BACKGROUND_PRESETS_BY_FAMILY[nextFamily]?.[0]?.id ?? 'swissHairlineGrid';
                    mutateDoc(
                      'change_bg_family',
                      `Switched ground family to ${nextFamily} (${firstPreset})`,
                      (d) => ({
                        ...d,
                        background: { ...d.background, family: nextFamily, preset: firstPreset, splatBackground: undefined },
                        beats: d.beats.map((b) =>
                          b.id === selectedBeat?.id && b.backgroundOverride?.enabled
                            ? { ...b, backgroundOverride: { ...b.backgroundOverride, family: nextFamily, preset: firstPreset } }
                            : b
                        ),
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
              {isSolidBackground(doc.background) && (
                <div style={{ marginBottom: '8px' }}>
                  <HexColorField label="Global solid color" value={doc.background.customBgColor ?? resolveAccessibleStagePalette(doc).bgBaseHex} onChange={(customBgColor) => mutateDoc('change_solid_bg_color', 'Changed global solid color', (d) => ({ ...d, background: { ...d.background, customBgColor } }))} />
                  {doc.background.customBgColor && <button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => mutateDoc('reset_solid_bg_color', 'Reset global solid color to mood', (d) => ({ ...d, background: { ...d.background, customBgColor: undefined } }))}>Use mood color</button>}
                </div>
              )}
              <label className="m2m-label">Ground Preset ({familyPresets.length} in Family)</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                {familyPresets.map((p) => {
                  const currentPreset = selectedBeat?.backgroundOverride?.enabled
                    ? effectiveBackgroundPreset({ family: selectedBeat.backgroundOverride.family ?? doc.background.family, preset: selectedBeat.backgroundOverride.preset ?? doc.background.preset })
                    : effectiveBackgroundPreset(doc.background);
                  const active = currentPreset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        mutateDoc('change_bg_preset', `Selected ground "${p.label}"`, (d) => ({
                          ...d,
                          background: { ...d.background, preset: p.id as BackgroundPreset, splatBackground: undefined },
                          beats: d.beats.map((b) =>
                            b.id === selectedBeat?.id && b.backgroundOverride?.enabled
                              ? { ...b, backgroundOverride: { ...b.backgroundOverride, preset: p.id as BackgroundPreset } }
                              : b
                          ),
                        }))
                      }
                      style={{
                        padding: '7px 9px',
                        textAlign: 'left',
                        fontSize: 'var(--m2m-font-md)',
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

            <div
              style={{
                padding: '9px 10px',
                borderRadius: 'var(--m2m-radius-sm)',
                background: 'var(--m2m-bg-inset)',
                border: '1px solid var(--m2m-border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: '5px',
                marginTop: '4px',
              }}
            >
              <label className="m2m-label" htmlFor="m2m-reflection-env-select">
                3D REFLECTION ENVIRONMENT (IBL)
              </label>
              <select
                id="m2m-reflection-env-select"
                data-testid="reflection-env-select"
                className="m2m-select"
                value={doc.background.reflectionEnv ?? 'studio'}
                onChange={(e) =>
                  mutateDoc(
                    'change_reflection_env',
                    `Set 3D reflection environment to ${e.target.value}`,
                    (d) => ({
                      ...d,
                      background: {
                        ...d.background,
                        reflectionEnv: e.target.value as 'studio' | 'city' | 'sunset' | 'neon' | 'none',
                      },
                    })
                  )
                }
              >
                <option value="studio">Softbox Studio (Default)</option>
                <option value="city">City Glass &amp; Sky</option>
                <option value="sunset">Golden Sunset Horizon</option>
                <option value="neon">Cyber Neon Rim</option>
                <option value="none">None (No IBL Reflections)</option>
              </select>
              <span style={{ fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-text-muted)' }}>
                Decoupled from the 2D stage background — drives metallic &amp; glass 3D reflections.
              </span>
            </div>

            {proMode && (
              <div data-testid="pro-lighting-rig-section" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <span className="m2m-label" style={{ marginTop: '4px' }}>
                  3D LIGHTING RIG &amp; SILHOUETTE SHUTTER FLASH
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1fr', gap: '8px', alignItems: 'end' }}>
                  <div>
                    <label className="m2m-label">Studio Lighting Rig</label>
                    <select
                      className="m2m-select"
                      value={doc.background.lightingRig}
                      onChange={(e) =>
                        mutateDoc('change_lighting_rig', `Switched 3D lighting rig to ${e.target.value}`, (d) => ({
                          ...d,
                          background: { ...d.background, lightingRig: e.target.value as LightingRig },
                        }))
                      }
                    >
                      {lightingRigSchema.options.map((rig) => (
                        <option key={rig} value={rig}>
                          {rig === 'softboxCyclorama' ? 'Softbox Cyclorama' : 'Macro Hardware Key-Light'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                      <span style={{ color: 'var(--m2m-text-secondary)' }}>Shutter Flash @</span>
                      <span className="m2m-mono">
                        {Math.round((doc.background.silhouetteFlashAtPct ?? 0) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.9}
                      step={0.05}
                      value={doc.background.silhouetteFlashAtPct ?? 0}
                      onChange={(e) =>
                        mutateDoc('change_silhouette_flash', 'Adjusted 1-frame negative silhouette flash timing', (d) => ({
                          ...d,
                          background: { ...d.background, silhouetteFlashAtPct: Number(e.target.value) },
                        }))
                      }
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '12px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={doc.background.flatSilhouetteMode}
                    onChange={(e) =>
                      mutateDoc('toggle_flat_silhouette', 'Toggled iPod Flat Silhouette mode', (d) => ({
                        ...d,
                        background: { ...d.background, flatSilhouetteMode: e.target.checked },
                      }))
                    }
                  />
                  iPod Flat Silhouette Mode (Pure White Hardware Hull on Obsidian Ground)
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '4px' }}>
                  <div>
                    <label className="m2m-label">3D Ground Floor Mode</label>
                    <select
                      className="m2m-select"
                      value={doc.background.floorMode ?? 'auto'}
                      onChange={(e) => {
                        const fm = e.target.value as 'auto' | 'none' | 'shadowCatcher' | 'reflectiveStudio';
                        mutateDoc('change_floor_mode', `Set 3D floorMode to ${fm}`, (d) => ({
                          ...d,
                          background: {
                            ...d.background,
                            floorMode: fm,
                            floorReflection: fm === 'reflectiveStudio' ? true : fm === 'none' || fm === 'shadowCatcher' ? false : d.background.floorReflection,
                          },
                        }));
                      }}
                    >
                      <option value="auto">Auto</option>
                      <option value="shadowCatcher">Shadow Catcher (Seamless)</option>
                      <option value="reflectiveStudio">Reflective Studio Horizon</option>
                      <option value="none">None (No Floor Shadow)</option>
                    </select>
                  </div>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                      <span style={{ color: 'var(--m2m-text-secondary)' }}>3D Bloom</span>
                      <span className="m2m-mono">{Math.round((doc.background.postFx?.bloom ?? 0) * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={doc.background.postFx?.bloom ?? 0}
                      onChange={(e) =>
                        mutateDoc('change_postfx_bloom', 'Adjusted 3D bloom', (d) => ({
                          ...d,
                          background: {
                            ...d.background,
                            postFx: {
                              vignette: d.background.postFx?.vignette ?? 0,
                              grain: d.background.postFx?.grain ?? 0,
                              ssao: d.background.postFx?.ssao ?? 0,
                              bloom: Number(e.target.value),
                            },
                          },
                        }))
                      }
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>
              </div>
            )}

            <span className="m2m-label" style={{ marginTop: '4px' }}>
              YOUR BRAND PALETTE & WATERMARK
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <HexColorField
                label="Primary Accent"
                value={doc.brandKit.accent}
                onChange={(hex) =>
                  mutateDoc('change_brand_accent', `Updated brand accent to ${hex}`, (d) => ({
                    ...d,
                    brandKit: { ...d.brandKit, accent: hex },
                  }))
                }
              />
              <HexColorField
                label="Secondary Accent"
                value={doc.brandKit.secondary}
                onChange={(hex) =>
                  mutateDoc('change_brand_secondary', `Updated secondary color to ${hex}`, (d) => ({
                    ...d,
                    brandKit: { ...d.brandKit, secondary: hex },
                  }))
                }
              />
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
                <div style={{ fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-text-muted)' }}>
                  Studio Corner Badge — Toggle or swap with your Brand Kit logo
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

        {/* ===================================================================
            3. CAMERA RIG & BEAT TRANSITIONS
           =================================================================== */}
        {activeTab === 'camera' && selectedBeat && (
          <>
            <AdvancedEngineSection tab="camera" doc={doc} beat={selectedBeat} layer={selectedLayer} mutateDoc={mutateDoc} />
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
                  min={1.0}
                  max={30.0}
                  step={0.2}
                  value={selectedBeat.durationSec}
                  onChange={(e) =>
                    updateSelectedBeat('Adjusted beat duration', { durationSec: Number(e.target.value), visualDurationSec: Number(e.target.value), visualDurationLocked: true })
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

            <div>
              <label className="m2m-label">Camera Move (within the beat)</label>
              <select
                className="m2m-select"
                value={selectedBeat.camera.move}
                onChange={(e) =>
                  updateSelectedBeat(`Set camera move ${e.target.value}`, {
                    camera: { ...selectedBeat.camera, move: e.target.value as typeof selectedBeat.camera.move },
                  })
                }
              >
                {cameraMoveSchema.options.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            {[
              { key: 'pitchX' as const, label: 'Pitch X (Tilt)', min: -80, max: 80, step: 1, unit: '°' },
              { key: 'yawY' as const, label: 'Yaw Y (360° Orbit)', min: -180, max: 180, step: 2, unit: '°' },
              { key: 'rollZ' as const, label: 'Dutch Roll Z', min: -25, max: 25, step: 0.5, unit: '°' },
              { key: 'zoom' as const, label: 'Zoom', min: 0.7, max: 1.8, step: 0.02, unit: '×' },
              { key: 'focalLengthMm' as const, label: 'Focal Length (lens)', min: 16, max: 200, step: 1, unit: 'mm' },
              { key: 'moveAmount' as const, label: 'Move Amount', min: 0, max: 1, step: 0.05, unit: '' },
              { key: 'dof' as const, label: 'Depth of Field strength', min: 0, max: 1, step: 0.05, unit: '' },
              { key: 'focusDistance' as const, label: 'Focus Distance (0 near - 1 far)', min: 0, max: 1, step: 0.05, unit: '' },
              { key: 'aperture' as const, label: 'Aperture (lower f = blurrier)', min: 1.2, max: 16, step: 0.2, unit: 'f' },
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

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '4px' }}>
              <div>
                <label className="m2m-label">Move Easing</label>
                <select
                  className="m2m-select"
                  value={selectedBeat.camera.moveEasing ?? 'easeInOut'}
                  onChange={(e) =>
                    updateSelectedBeat('Set camera move easing', {
                      camera: { ...selectedBeat.camera, moveEasing: e.target.value as 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' },
                    })
                  }
                >
                  {(['linear', 'easeIn', 'easeOut', 'easeInOut'] as const).map((ease) => (
                    <option key={ease} value={ease}>
                      {ease}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: '4px' }}>
                <label className="m2m-check" style={{ fontSize: 'var(--m2m-font-md)' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(selectedBeat.camera.shutterBlur)}
                    onChange={(e) =>
                      updateSelectedBeat('Toggled camera shutter blur', {
                        camera: { ...selectedBeat.camera, shutterBlur: e.target.checked },
                      })
                    }
                  />
                  Shutter Blur
                </label>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '4px' }}>
              <div>
                <label className="m2m-label">Focus Anchor A</label>
                <select
                  className="m2m-select"
                  value={selectedBeat.camera.focusAnchorA ?? ''}
                  onChange={(e) =>
                    updateSelectedBeat('Set camera focus anchor A', {
                      camera: { ...selectedBeat.camera, focusAnchorA: e.target.value || undefined },
                    })
                  }
                >
                  <option value="">(none)</option>
                  {selectedBeat.layers.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="m2m-label">Focus Anchor B</label>
                <select
                  className="m2m-select"
                  value={selectedBeat.camera.focusAnchorB ?? ''}
                  onChange={(e) =>
                    updateSelectedBeat('Set camera focus anchor B', {
                      camera: { ...selectedBeat.camera, focusAnchorB: e.target.value || undefined },
                    })
                  }
                >
                  <option value="">(none)</option>
                  {selectedBeat.layers.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '8px', alignItems: 'center', marginTop: '4px' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--m2m-text-secondary)' }}>Focus Rack (s)</span>
                  <span className="m2m-mono">{(selectedBeat.camera.focusRackSec ?? 1.2).toFixed(2)}s</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={6}
                  step={0.1}
                  value={selectedBeat.camera.focusRackSec ?? 1.2}
                  onChange={(e) =>
                    updateSelectedBeat('Adjusted focus rack duration', {
                      camera: { ...selectedBeat.camera, focusRackSec: Number(e.target.value) },
                    })
                  }
                  style={{ width: '100%' }}
                />
              </div>
              <label className="m2m-check" style={{ fontSize: 'var(--m2m-font-md)', paddingTop: '12px' }}>
                <input
                  type="checkbox"
                  checked={Boolean(selectedBeat.camera.locked)}
                  onChange={(e) =>
                    updateSelectedBeat('Toggled camera lock', {
                      camera: { ...selectedBeat.camera, locked: e.target.checked },
                    })
                  }
                />
                Lock Camera
              </label>
            </div>
          </>
        )}

        {/* ===================================================================
            4. AUDIO STUDIO, PROJECT FORMAT & QA REPORT
           =================================================================== */}
        {activeTab === 'format' && (
          <>
            <AudioStudioSection />

            <div
              style={{
                borderTop: '1px solid var(--m2m-border-subtle)',
                paddingTop: '12px',
                marginTop: '4px',
              }}
            >
              <span className="m2m-label">PROJECT FORMAT &amp; RENDER SPECTRUM</span>
            </div>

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

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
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
