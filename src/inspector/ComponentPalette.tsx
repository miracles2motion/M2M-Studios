import React, { useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  ArrowUp,
  ArrowDown,
  BarChart3,
  Box,
  CheckSquare,
  Cuboid,
  Hash,
  Image as ImageIcon,
  Layers,
  Plus,
  Shapes,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  SkillComponentPreviewCard,
  SkillDetailSheet,
} from '../marketplace/SkillDetailSheet';
import type { SkillComponentRecipe, TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import {
  applyTasteSkillToDoc,
  BUILTIN_TASTE_SKILLS,
  getSkillById,
} from '../marketplace/tasteSkillsRegistry';
import { useStudioStore } from '../store/studioStore';
import { readUserGlb } from '../ops/creationPolicy';
import { preloadUserGlb } from '../stage/three/uploadedGlb';
import {
  cardWidgetKindSchema,
  DEFAULT_PRIMITIVE_3D_COLOR,
  DEFAULT_VOXEL_PARTICLE_PALETTE,
  primitive3dShapeSchema,
  type Primitive3DShape,
  type CardWidgetKind,
  type ShapeKind,
} from '../types/motionDoc';

const resolveHex = (value: string, fallback: string): string => /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;

export const ComponentPalette: React.FC = () => {
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const glbInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadStatus, setUploadStatus] = useState('');
  const [detailSkill, setDetailSkill] = useState<TasteSkillSpec | null>(null);
  const [skillRevision, setSkillRevision] = useState(0);
  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const selectedLayerId = useStudioStore((s) => s.selectedLayerId);
  const selectedLayerIds = useStudioStore((s) => s.selectedLayerIds);
  const isMultiSelectMode = useStudioStore((s) => s.isMultiSelectMode);
  const setMultiSelectMode = useStudioStore((s) => s.setMultiSelectMode);
  const selectLayer = useStudioStore((s) => s.selectLayer);
  const selectAllSceneLayers = useStudioStore((s) => s.selectAllSceneLayers);
  const centralizeSelectedLayers = useStudioStore((s) => s.centralizeSelectedLayers);
  const setInspectorTab = useStudioStore((s) => s.setInspectorTab);
  const addLayerToSelectedBeat = useStudioStore((s) => s.addLayerToSelectedBeat);
  const deleteSelectedLayer = useStudioStore((s) => s.deleteSelectedLayer);
  const reorderSelectedLayer = useStudioStore((s) => s.reorderSelectedLayer);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);

  const activeSkill = useMemo(() => {
    const id = activeProject?.doc.tasteSkillId;
    if (id) {
      return getSkillById(id) ?? BUILTIN_TASTE_SKILLS[0];
    }
    return BUILTIN_TASTE_SKILLS[0];
  }, [activeProject?.doc.tasteSkillId, skillRevision]);

  if (!activeProject) return null;
  const currentBeat =
    activeProject.doc.beats.find((b) => b.id === selectedBeatId) ?? activeProject.doc.beats[0];
  const componentDefs = activeProject.doc.componentDefinitions ?? [];
  const selectedSingleLayer = currentBeat.layers.find((l) => l.id === selectedLayerId);

  const handleStampSkillRecipe = (recipe: SkillComponentRecipe) => {
    for (const layerSpec of recipe.layers) {
      addLayerToSelectedBeat({
        ...layerSpec,
        kind: layerSpec.kind ?? 'text',
        name: layerSpec.name || recipe.name,
      });
    }
    setInspectorTab('properties');
  };

  const handleSaveSelectedAsComponent = () => {
    if (!selectedSingleLayer) return;
    const defId = `cmp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    mutateDoc('component_save', `Saved component "${selectedSingleLayer.name}"`, (d) => ({
      ...d,
      componentDefinitions: [
        ...(d.componentDefinitions ?? []),
        {
          id: defId,
          name: selectedSingleLayer.name,
          layers: [{ ...selectedSingleLayer, id: `${defId}-root` }],
          updatedAt: Date.now(),
        },
      ],
    }));
  };

  const handleInsertComponent = (defId: string) => {
    const def = componentDefs.find((c) => c.id === defId);
    if (!def) return;
    mutateDoc('component_insert', `Inserted component "${def.name}"`, (d) => ({
      ...d,
      beats: d.beats.map((b) =>
        b.id === currentBeat.id
          ? {
              ...b,
              componentInstances: [
                ...(b.componentInstances ?? []),
                {
                  id: `inst-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
                  componentId: def.id,
                  x: 50,
                  y: 50,
                  scale: 1,
                },
              ],
            }
          : b
      ),
    }));
  };

  const handleAddText = (
    name: string,
    text: string,
    textRole: 'hero' | 'title' | 'subtitle' | 'monoLabel',
    fontSizeMu: number,
    fontWeight: number
  ) => {
    addLayerToSelectedBeat({
      kind: 'text',
      name,
      text,
      textRole,
      fontSizeMu,
      fontWeight,
      widthPct: 80,
      align: 'left',
      entrance: 'wordBlurRise',
    });
    setInspectorTab('properties');
  };

  const handleAddMetric = () => {
    addLayerToSelectedBeat({
      kind: 'metric',
      name: 'Kinetic Stat',
      metricValue: '94%',
      metricLabel: 'Key outcome metric',
      fontSizeMu: 11.5,
      widthPct: 72,
      align: 'left',
      entrance: 'scaleSnapLock',
    });
  };

  const handleUploadGlbModel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const projectId = activeProject.id;
    try {
      setUploadStatus('Validating and loading your model...');
      const dataUrl = await readUserGlb(file);
      await preloadUserGlb(dataUrl);
      if (useStudioStore.getState().activeProject?.id !== projectId) return;
      addLayerToSelectedBeat({
        kind: 'model3d',
        name: file.name.slice(0, 24),
        assembly3d: 'CustomGlb',
        material3d: 'pixarSoftClay',
        glbDataUrl: dataUrl,
        widthPct: 58,
        spinSpeed: 0,
        entrance: 'none',
      });
      setInspectorTab('properties');
      setUploadStatus('Your uploaded model is ready.');
    } catch (error) { setUploadStatus(error instanceof Error ? error.message : 'The model could not be uploaded.'); }
  };

  const handleAddPrimitive3d = (primitiveShape: Primitive3DShape) => {
    const label = primitiveShape === 'roundedCube' ? 'Rounded Cube' : primitiveShape[0].toUpperCase() + primitiveShape.slice(1);
    addLayerToSelectedBeat({
      kind: 'model3d',
      name: label,
      assembly3d: 'Primitive3D',
      primitiveShape,
      primitiveColor: resolveHex(activeProject.doc.brandKit.accent, DEFAULT_PRIMITIVE_3D_COLOR),
      material3d: 'glossyVinylToy',
      widthPct: primitiveShape === 'phone' ? 34 : 30,
      heightScale: 1,
      rot3dX: 8,
      rot3dY: -14,
      spinSpeed: 0,
      faceDecals: {},
      entrance: 'popSpring',
    });
    setInspectorTab('properties');
  };

  const handleAddVoxelSwarm = () => {
    addLayerToSelectedBeat({
      kind: 'model3d',
      name: 'Voxel Swarm',
      assembly3d: 'VoxelSwarm3D',
      swarmFormation: 'vortex',
      particleCount: 120,
      particleShape3d: 'cube',
      particlePalette: [
        resolveHex(activeProject.doc.brandKit.accent, DEFAULT_VOXEL_PARTICLE_PALETTE[0]),
        resolveHex(activeProject.doc.brandKit.secondary, DEFAULT_VOXEL_PARTICLE_PALETTE[1]),
      ],
      swarmTargetShape: 'roundedCube',
      formationProgress: 0,
      widthPct: 48,
      heightScale: 1,
      spinSpeed: 0.12,
      entrance: 'none',
    });
    setInspectorTab('properties');
  };

  const handleAddWidget = (widgetKind: CardWidgetKind) => {
    addLayerToSelectedBeat({
      kind: 'widget',
      name: widgetKind,
      widgetKind,
      widthPct: 80,
      entrance: 'slideUp',
    });
  };

  const handleAddShape = (shapeKind: ShapeKind, label: string) => {
    addLayerToSelectedBeat({
      kind: 'shape',
      name: label,
      shapeKind,
      widthPct: shapeKind === 'pillLine' ? 38 : shapeKind === 'arrowRight' ? 32 : 44,
      colorTone: 'accent',
      fillMode: shapeKind === 'frameBox' ? 'glass' : 'solid',
      entrance: 'popSpring',
    });
  };

  const handleAddVector = (primitive: 'path' | 'circle' | 'star' | 'wave' | 'spiral' | 'ring', label: string) => {
    addLayerToSelectedBeat({
      kind: 'vector', name: label, vectorPrimitive: primitive, widthPct: 48, heightScale: 1.2,
      vectorFill: { kind: primitive === 'wave' || primitive === 'spiral' || primitive === 'path' ? 'none' : 'linearGradient', color: activeProject.doc.brandKit.accent, secondaryColor: activeProject.doc.brandKit.secondary, angleDeg: 35, opacity: 0.94 },
      vectorStroke: { kind: 'solid', color: activeProject.doc.brandKit.accent, secondaryColor: activeProject.doc.brandKit.secondary, angleDeg: 0, opacity: 1 },
      vectorStrokeWidth: 2.4, vectorTrimAnimated: true, vectorPoints: 5,
      entrance: 'focusPull', soundCue: 'softWhoosh',
    });
    setInspectorTab('properties');
  };

  const handleUploadLogoLayer = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      mutateDoc('upload_user_logo', `Uploaded custom brand image "${file.name}"`, (d) => ({
        ...d,
        brandKit: { ...d.brandKit, customLogoDataUrl: dataUrl },
      }));
      addLayerToSelectedBeat({
        kind: 'logo',
        name: file.name.slice(0, 24),
        logoDataUrl: dataUrl,
        widthPct: 36,
        entrance: 'scaleSnapLock',
      });
    };
    reader.readAsDataURL(file);
  };

  const widgetOptions = cardWidgetKindSchema.options.filter((w) => w !== 'none');

  return (
    <div
      className="m2m-scroll"
      style={{
        height: '100%',
        overflowY: 'auto',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        background: 'var(--m2m-bg-surface)',
      }}
    >
      {/* 0. Active Taste Skill Kit */}
      {activeSkill && (
        <div
          data-testid="palette-skill-kit"
          style={{
            padding: '10px',
            borderRadius: 'var(--m2m-radius-md)',
            border: '1px solid var(--m2m-border-accent)',
            background: 'var(--m2m-bg-inset)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
            <span className="m2m-label" style={{ margin: 0 }}>
              <Sparkles size={11} style={{ verticalAlign: 'middle' }} /> SKILL KIT · {activeSkill.name}
            </span>
            <div style={{ display: 'flex', gap: '4px' }}>
              <button
                type="button"
                className="m2m-btn"
                style={{ height: '24px', padding: '0 7px', fontSize: '10.5px' }}
                onClick={() => window.dispatchEvent(new CustomEvent('m2m:open-skill-picker'))}
                title="Switch active Taste Skill"
              >
                Switch
              </button>
              <button
                type="button"
                className="m2m-btn m2m-btn-primary"
                style={{ height: '24px', padding: '0 7px', fontSize: '10.5px' }}
                onClick={() => setDetailSkill(activeSkill)}
                title="Inspect Skill Kit or add a new AI component"
              >
                <Plus size={11} /> Add Component
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            {activeSkill.components.map((recipe) => (
              <SkillComponentPreviewCard
                key={recipe.id}
                recipe={recipe}
                surfaceBg={activeSkill.palette.surface}
                cardBg={activeSkill.palette.card}
                ink={activeSkill.palette.ink}
                mutedInk={activeSkill.palette.mutedInk}
                border={activeSkill.palette.border}
                accent={activeSkill.palette.accent}
                compact
                onClick={() => handleStampSkillRecipe(recipe)}
              />
            ))}
          </div>
        </div>
      )}

      {/* 1. Typography Blocks */}
      <div>
        <span className="m2m-label">
          <Type size={11} style={{ verticalAlign: 'middle' }} /> ADD TEXT & NUMBERS
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          <button
            type="button"
            className="m2m-btn"
            style={{ justifyContent: 'flex-start', fontSize: '12px' }}
            onClick={() => handleAddText('Hero Headline', 'Bold *hero* statement', 'hero', 6.8, 800)}
          >
            <Type size={13} /> Hero Title
          </button>
          <button
            type="button"
            className="m2m-btn"
            style={{ justifyContent: 'flex-start', fontSize: '12px' }}
            onClick={() => handleAddText('Subtitle', 'Supporting context line', 'subtitle', 3.9, 500)}
          >
            <Type size={13} /> Subtitle
          </button>
          <button
            type="button"
            className="m2m-btn"
            style={{ justifyContent: 'flex-start', fontSize: '12px' }}
            onClick={handleAddMetric}
          >
            <Hash size={13} /> Kinetic Stat
          </button>
          <button
            type="button"
            className="m2m-btn"
            style={{ justifyContent: 'flex-start', fontSize: '12px' }}
            onClick={() => handleAddText('Mono Note', '00:14 · TELEMETRY', 'monoLabel', 2.8, 600)}
          >
            <Type size={13} /> Mono Note
          </button>
        </div>
      </div>

      {/* 2. Human-uploaded GLB models */}
      <div>
        <span className="m2m-label">
          <Cuboid size={11} style={{ verticalAlign: 'middle' }} /> 3D OBJECTS & MODELS
        </span>
        <div style={{ marginTop: '8px' }} className="m2m-label">PROCEDURAL PRIMITIVES</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '6px' }}>
          {primitive3dShapeSchema.options.map((shape) => (
            <button key={shape} type="button" className="m2m-btn" style={{ justifyContent: 'flex-start', fontSize: '11px' }} onClick={() => handleAddPrimitive3d(shape)}>
              <Cuboid size={12} /> {shape === 'roundedCube' ? 'Rounded Cube' : shape[0].toUpperCase() + shape.slice(1)}
            </button>
          ))}
          <button type="button" className="m2m-btn" style={{ justifyContent: 'flex-start', fontSize: '11px' }} onClick={handleAddVoxelSwarm}>
            <Sparkles size={12} /> Voxel Swarm
          </button>
        </div>
        <p className="m2m-vector-hint">Editable deterministic geometry and voxel swarms render in the live stage and export. Human-uploaded GLB models remain supported below.</p>

        <input
          ref={glbInputRef}
          type="file"
          accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
          style={{ display: 'none' }}
          onChange={handleUploadGlbModel}
        />
        <div style={{ marginTop: '8px' }} className="m2m-label">GLSL SHADER 3D</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px', marginBottom: '6px' }}>
          {(
            [
              ['liquidChrome', 'Liquid Chrome'],
              ['liquidGlass', 'Liquid Glass'],
              ['volumetricAurora', 'Aurora'],
              ['flutedGlass', 'Fluted Glass'],
              ['sdfMetaballs', 'Metaballs'],
            ] as const
          ).map(([preset, label]) => (
            <button
              key={preset}
              type="button"
              className="m2m-btn"
              style={{ justifyContent: 'flex-start', fontSize: '11px' }}
              onClick={() => {
                addLayerToSelectedBeat({
                  kind: 'model3d',
                  name: label,
                  assembly3d: 'ShaderStage3D',
                  shaderPreset: preset,
                  shaderIntensity: 1.0,
                  shaderSpeed: 1.0,
                  primitiveColor: activeProject.doc.brandKit.accent,
                  emissiveColor: activeProject.doc.brandKit.secondary,
                  widthPct: 50,
                  entrance: 'focusPull',
                });
                setInspectorTab('properties');
              }}
            >
              <Sparkles size={12} /> {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="m2m-btn"
          style={{ width: '100%', marginTop: '6px', fontSize: '12px' }}
          onClick={() => glbInputRef.current?.click()}
        >
          <Upload size={13} /> Upload Your .glb / .gltf 3D Model
        </button>
        <p className="m2m-vector-hint">Upload a self-contained GLB you own. Procedural geometry is available above; no model bytes are synthesized.</p>
        {uploadStatus && <p role="status" className="m2m-vector-hint">{uploadStatus}</p>}
      </div>

      {/* 3. Shapes, Pointers & Custom Brand Image */}
      <div>
        <span className="m2m-label">
          <Shapes size={11} style={{ verticalAlign: 'middle' }} /> SHAPES, CALLOUTS & MEDIA
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          {[
            { id: 'pillLine' as const, label: 'Accent Line' },
            { id: 'arrowRight' as const, label: 'Pointer Arrow' },
            { id: 'frameBox' as const, label: 'Glass Frame' },
            { id: 'circleOrb' as const, label: 'Glow Orb' },
            { id: 'crosshair' as const, label: 'Crosshair' },
            { id: 'highlightBlock' as const, label: 'Highlight Box' },
            { id: 'particleBurst' as const, label: 'Particle Burst' },
          ].map((sh) => (
            <button
              key={sh.id}
              type="button"
              className="m2m-btn"
              style={{ justifyContent: 'flex-start', fontSize: '11.5px' }}
              onClick={() => handleAddShape(sh.id, sh.label)}
            >
              <Box size={12} /> {sh.label}
            </button>
          ))}
        </div>

        <div style={{ marginTop: '10px' }} className="m2m-label">EDITABLE VECTOR STUDIO</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '6px' }}>
          {[
            ['path', 'Bezier Path'], ['circle', 'Vector Circle'], ['star', 'Parametric Star'],
            ['wave', 'Draw-on Wave'], ['spiral', 'Vector Spiral'], ['ring', 'Gradient Ring'],
          ].map(([id, label]) => (
            <button key={id} type="button" className="m2m-btn" style={{ justifyContent: 'flex-start', fontSize: '11.5px' }} onClick={() => handleAddVector(id as 'path' | 'circle' | 'star' | 'wave' | 'spiral' | 'ring', label)}>
              <Shapes size={12} /> {label}
            </button>
          ))}
        </div>

        <input
          ref={logoInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          style={{ display: 'none' }}
          onChange={handleUploadLogoLayer}
        />
        <button
          type="button"
          className="m2m-btn"
          style={{ width: '100%', marginTop: '6px', fontSize: '12px' }}
          onClick={() => logoInputRef.current?.click()}
        >
          <ImageIcon size={13} /> Upload Custom Logo / Graphic
        </button>
      </div>

      {/* 4. All 20 Choreographed Motion Widgets */}
      <div>
        <span className="m2m-label">
          <BarChart3 size={11} style={{ verticalAlign: 'middle' }} /> MOTION WIDGETS ({widgetOptions.length})
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '6px' }}>
          {widgetOptions.map((wk) => (
            <button
              key={wk}
              type="button"
              className="m2m-btn"
              style={{
                justifyContent: 'flex-start',
                fontSize: '11px',
                padding: '0 8px',
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              onClick={() => handleAddWidget(wk)}
              title={`Drop ${wk} onto canvas`}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                + {wk}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* 5. Active Beat Scene-Graph Layer Stack */}
      {currentBeat && (
        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '6px',
              marginBottom: '6px',
              flexWrap: 'wrap',
            }}
          >
            <span className="m2m-label" style={{ margin: 0 }}>
              <Layers size={11} style={{ verticalAlign: 'middle' }} /> LAYERS ON THIS BEAT ({currentBeat.layers.length})
            </span>

            {currentBeat.layers.length > 0 && (
              <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                <button
                  type="button"
                  className="m2m-btn"
                  style={{
                    height: '24px',
                    padding: '0 7px',
                    fontSize: '10.5px',
                    background: isMultiSelectMode ? 'var(--m2m-accent-soft)' : undefined,
                    borderColor: isMultiSelectMode ? 'var(--m2m-border-accent)' : undefined,
                  }}
                  onClick={() => setMultiSelectMode(!isMultiSelectMode)}
                  title="Toggle Multi-Select mode to pick multiple layers"
                >
                  <CheckSquare size={11} /> Multi
                </button>
                {currentBeat.layers.length > 1 && (
                  <button
                    type="button"
                    className="m2m-btn"
                    style={{ height: '24px', padding: '0 7px', fontSize: '10.5px' }}
                    onClick={selectAllSceneLayers}
                    title="Select all layers on this beat"
                  >
                    All
                  </button>
                )}
                {(selectedLayerIds.length > 0 || selectedLayerId) && (
                  <button
                    type="button"
                    className="m2m-btn"
                    style={{ height: '24px', padding: '0 8px', fontSize: '10.5px', fontWeight: 700 }}
                    onClick={centralizeSelectedLayers}
                    title="Centralise selected layers cleanly without overlap"
                  >
                    <AlignCenter size={11} /> Centralise
                  </button>
                )}
              </div>
            )}
          </div>

          <div
            style={{
              marginBottom: '8px',
              padding: '7px 8px',
              borderRadius: 'var(--m2m-radius-sm)',
              border: '1px solid var(--m2m-border-subtle)',
              background: 'var(--m2m-bg-inset)',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
              <span className="m2m-label" style={{ margin: 0 }}>
                REUSABLE COMPONENTS ({componentDefs.length})
              </span>
              {selectedSingleLayer && (
                <button
                  type="button"
                  className="m2m-btn"
                  style={{ height: '22px', padding: '0 7px', fontSize: '10.5px' }}
                  onClick={handleSaveSelectedAsComponent}
                >
                  Save Selected
                </button>
              )}
            </div>
            {componentDefs.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                {componentDefs.map((def) => (
                  <button
                    key={def.id}
                    type="button"
                    className="m2m-btn"
                    style={{ height: '24px', padding: '0 8px', fontSize: '10.5px' }}
                    onClick={() => handleInsertComponent(def.id)}
                    title={`Insert instance of ${def.name}`}
                  >
                    + {def.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {currentBeat.layers.length === 0 ? (
            <div style={{ fontSize: '11.5px', color: 'var(--m2m-text-muted)' }}>
              No layers yet — tap any component above or double-tap the canvas.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              {currentBeat.layers.map((lyr) => {
                const sel = selectedLayerIds.includes(lyr.id) || lyr.id === selectedLayerId;
                return (
                  <div
                    key={lyr.id}
                    onClick={(e) =>
                      selectLayer(lyr.id, {
                        additive: e.shiftKey || e.metaKey || e.ctrlKey || isMultiSelectMode,
                      })
                    }
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '6px 9px',
                      borderRadius: 'var(--m2m-radius-sm)',
                      background: sel ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-inset)',
                      border: `1px solid ${sel ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'}`,
                      cursor: 'pointer',
                      fontSize: '12px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {(isMultiSelectMode || selectedLayerIds.length > 1) && (
                        <input
                          type="checkbox"
                          checked={sel}
                          readOnly
                          style={{ pointerEvents: 'none', margin: 0 }}
                        />
                      )}
                      <strong className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-muted)' }}>
                        [{lyr.kind}]
                      </strong>{' '}
                      <span>{lyr.name}</span>
                    </div>
                    {sel && selectedLayerIds.length <= 1 && (
                      <div style={{ display: 'flex', gap: '3px' }} onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="m2m-icon-btn"
                          style={{ width: '22px', height: '22px' }}
                          onClick={() => reorderSelectedLayer('backward')}
                          title="Send Backward"
                        >
                          <ArrowDown size={12} />
                        </button>
                        <button
                          type="button"
                          className="m2m-icon-btn"
                          style={{ width: '22px', height: '22px' }}
                          onClick={() => reorderSelectedLayer('forward')}
                          title="Bring Forward"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          className="m2m-icon-btn"
                          style={{ width: '22px', height: '22px', color: 'var(--m2m-danger)' }}
                          onClick={deleteSelectedLayer}
                          title="Delete Layer"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {detailSkill && (
        <SkillDetailSheet
          skill={detailSkill}
          onClose={() => setDetailSkill(null)}
          onSkillUpdated={(updated) => {
            setDetailSkill(updated);
            setSkillRevision((r) => r + 1);
          }}
          onApplyToProject={(sk) => {
            mutateDoc('apply_taste_skill', `Applied Taste Skill "${sk.name}"`, (doc) =>
              applyTasteSkillToDoc(doc, sk)
            );
            setSkillRevision((r) => r + 1);
          }}
        />
      )}
    </div>
  );
};
