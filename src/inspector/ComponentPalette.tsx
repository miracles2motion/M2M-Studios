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
  Globe,
  Cpu,
} from 'lucide-react';
import {
  STARTER_THING_CATALOG,
  STARTER_THING_META,
  instantiateStarterThing,
} from '../data/starterThingsCatalog';
import {
  SkillComponentPreviewCard,
  SkillDetailSheet,
} from '../marketplace/SkillDetailSheet';
import type { SkillComponentRecipe, TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { useSkillDeleteConfirmation } from '../marketplace/SkillDeleteConfirmation';
import {
  applyTasteSkillToDoc,
  BUILTIN_TASTE_SKILLS,
  getSkillById,
  removeSkillFromLibrary,
} from '../marketplace/tasteSkillsRegistry';
import { useStudioStore } from '../store/studioStore';
import { readUserGlb, validateEmbeddedSkillGlb } from '../ops/creationPolicy';
import { allocateSkillStampBase, hydrateSkillComponentRef, resolveSkillStageMode, skillRecipeSlotDefaults } from '../ops/hydrateSkillComponents';
import { collectSkillSlotTokens } from '../marketplace/skillImport';
import { skillPaletteForMode, type SkillColorMode } from '../marketplace/skillPalette';
import { getDefaultWidgetData } from '../stage/widgets/MotionWidgets';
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
  const [stampError, setStampError] = useState('');
  const [stampColorMode, setStampColorMode] = useState<SkillColorMode>('auto');
  const [detailSkill, setDetailSkill] = useState<TasteSkillSpec | null>(null);
  const [skillRevision, setSkillRevision] = useState(0);
  const [slotPrompt, setSlotPrompt] = useState<{ recipe: SkillComponentRecipe; slots: string[]; values: Record<string, string> } | null>(null);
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

  const deletion = useSkillDeleteConfirmation((skillId) => {
    removeSkillFromLibrary(skillId);
    setDetailSkill(null);
    setSkillRevision((r) => r + 1);
  });

  if (!activeProject) return null;
  const currentBeat =
    activeProject.doc.beats.find((b) => b.id === selectedBeatId) ?? activeProject.doc.beats[0];
  const componentDefs = activeProject.doc.componentDefinitions ?? [];
  const activeMode = stampColorMode === 'auto' ? resolveSkillStageMode(activeProject.doc, currentBeat, activeSkill) : stampColorMode;
  const activeSkillPalette = skillPaletteForMode(activeSkill, activeMode, activeProject.doc.tasteSkillId === activeSkill.id ? activeProject.doc.brandKit.variableModes?.[activeMode] : undefined);

  const resolveSelectedGroupLayers = () => {
    const pickedIds = new Set<string>(selectedLayerIds);
    if (selectedLayerId) pickedIds.add(selectedLayerId);
    if (pickedIds.size === 0) return [];
    const direct = currentBeat.layers.filter((l) => pickedIds.has(l.id));
    if (direct.length === 1 && direct[0].groupId) {
      const gid = direct[0].groupId;
      const groupMembers = currentBeat.layers.filter((l) => l.groupId === gid);
      if (groupMembers.length > 1) return groupMembers;
    }
    return direct;
  };
  const savableComponentLayers = resolveSelectedGroupLayers();

  const stampRecipeLayers = (recipe: SkillComponentRecipe, slotValues: Record<string, string>): boolean => {
    setStampError('');
    try {
    const occupied = new Set(currentBeat.layers.map((layer) => layer.id));
    const base = allocateSkillStampBase(recipe.id, occupied);
    const mode = stampColorMode === 'auto' ? resolveSkillStageMode(activeProject.doc, currentBeat, activeSkill) : stampColorMode;
    const groups = new Set(currentBeat.layers.map((layer) => layer.groupId).filter(Boolean));
    let hash = 2166136261; for (const ch of base) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
    let groupId = `stamp-${(hash >>> 0).toString(36)}`; let groupSuffix = 2; while (groups.has(groupId)) groupId = `stamp-${(hash >>> 0).toString(36)}-${groupSuffix++}`;
    const expanded = hydrateSkillComponentRef({ id: base, groupId, kind: 'shape', componentRef: recipe.id, colorMode: stampColorMode, x: 50, y: 50, slotValues }, [recipe], { skill: activeSkill, mode, occupiedIds: occupied, motionSignature: activeProject.doc.motionSignature, thingDefinitions: activeProject.doc.thingDefinitions, ...(mode && activeProject.doc.tasteSkillId === activeSkill.id && activeProject.doc.brandKit.variableModes?.[mode] ? { palette: activeProject.doc.brandKit.variableModes[mode] } : {}) });
    if (expanded.length) {
      for (const layer of expanded) if (layer.kind === 'model3d' && layer.glbDataUrl) validateEmbeddedSkillGlb(layer.glbDataUrl);
      mutateDoc('skill_component_stamp', `Stamped ${recipe.name}`, (doc) => ({ ...doc, beats: doc.beats.map((beat) => beat.id === currentBeat.id ? { ...beat, layers: [...beat.layers, ...expanded] } : beat) }));
      selectLayer(expanded[0].id);
    }
    setInspectorTab('properties');
    return true;
    } catch (error) { setStampError(error instanceof Error ? error.message : 'The component could not be stamped.'); return false; }
  };

  const handleStampSkillRecipe = (recipe: SkillComponentRecipe) => {
    const tokens = new Set<string>([...(recipe.slots ?? []), ...collectSkillSlotTokens(recipe.layers, recipe.slots ?? [])]);
    if (tokens.size === 0) { stampRecipeLayers(recipe, {}); return; }
    setSlotPrompt({ recipe, slots: [...tokens], values: skillRecipeSlotDefaults(recipe, activeSkillPalette) });
  };

  const confirmSlotPrompt = () => {
    if (!slotPrompt) return;
    if (stampRecipeLayers(slotPrompt.recipe, slotPrompt.values)) setSlotPrompt(null);
  };

  const handleSaveSelectedAsComponent = () => {
    const groupLayers = resolveSelectedGroupLayers();
    if (groupLayers.length === 0) return;
    const defId = `cmp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const cx = groupLayers.reduce((sum, l) => sum + l.x, 0) / groupLayers.length;
    const cy = groupLayers.reduce((sum, l) => sum + l.y, 0) / groupLayers.length;
    const idMap = new Map<string, string>();
    groupLayers.forEach((l, idx) => {
      idMap.set(l.id, `${defId}-item-${idx}`);
    });
    const normalizedLayers = groupLayers.map((l) => ({
      ...l,
      id: idMap.get(l.id)!,
      x: Number((l.x - cx).toFixed(3)),
      y: Number((l.y - cy).toFixed(3)),
      groupId: groupLayers.length > 1 ? `${defId}-grp` : undefined,
      parentLayerId: l.parentLayerId && idMap.has(l.parentLayerId) ? idMap.get(l.parentLayerId) : undefined,
      layoutParentId: l.layoutParentId && idMap.has(l.layoutParentId) ? idMap.get(l.layoutParentId) : undefined,
    }));
    const compName =
      groupLayers.length > 1
        ? `${groupLayers[0].name} Group (${groupLayers.length})`
        : groupLayers[0].name;
    mutateDoc('component_save', `Saved component "${compName}"`, (d) => ({
      ...d,
      componentDefinitions: [
        ...(d.componentDefinitions ?? []),
        {
          id: defId,
          name: compName,
          layers: normalizedLayers,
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

  const handleAddCurvedOrExtruded3d = (
    mode: 'Sheet3D' | 'Extrude3D' | 'Lathe3D' | 'Tube3D' | 'PointCloud3D',
  ) => {
    const accentHex = resolveHex(activeProject.doc.brandKit.accent, DEFAULT_PRIMITIVE_3D_COLOR);
    const secondaryHex = resolveHex(activeProject.doc.brandKit.secondary, DEFAULT_VOXEL_PARTICLE_PALETTE[1]);
    if (mode === 'Sheet3D') {
      addLayerToSelectedBeat({
        kind: 'model3d',
        name: 'Curved Sheet 3D',
        assembly3d: 'Sheet3D',
        geometryPathData: 'M 10 10 L 90 10 L 90 90 L 10 90 Z',
        extrudeDepth: 0,
        primitiveColor: accentHex,
        material3d: 'fresnelGlass',
        transmission: 0.55,
        deform3d: {
          bend: 0.28,
          cup: 0.14,
          twist: 0.08,
          windStrength: 0.22,
          windSpeed: 1.1,
          anchor: 'bottom',
        },
        widthPct: 46,
        rot3dX: 12,
        rot3dY: -18,
        spinSpeed: 0.08,
        entrance: 'popSpring',
      });
    } else if (mode === 'Extrude3D') {
      addLayerToSelectedBeat({
        kind: 'model3d',
        name: 'Extruded Emblem 3D',
        assembly3d: 'Extrude3D',
        geometryPathData: 'M 50 6 L 63 36 L 95 39 L 70 60 L 78 92 L 50 75 L 22 92 L 30 60 L 5 39 L 37 36 Z',
        extrudeDepth: 0.28,
        bevelSize: 0.04,
        bevelThickness: 0.04,
        bevelSegments: 4,
        primitiveColor: accentHex,
        material3d: 'glossyVinylToy',
        widthPct: 44,
        rot3dX: 10,
        rot3dY: -16,
        spinSpeed: 0.14,
        entrance: 'popSpring',
      });
    } else if (mode === 'Lathe3D') {
      addLayerToSelectedBeat({
        kind: 'model3d',
        name: 'Lathe Vessel 3D',
        assembly3d: 'Lathe3D',
        latheProfile: [
          { r: 0.02, y: -0.5 },
          { r: 0.28, y: -0.46 },
          { r: 0.44, y: -0.1 },
          { r: 0.34, y: 0.25 },
          { r: 0.22, y: 0.42 },
          { r: 0.28, y: 0.52 },
        ],
        geometrySegments: 36,
        primitiveColor: accentHex,
        material3d: 'pixarSoftClay',
        widthPct: 42,
        rot3dX: 10,
        rot3dY: -14,
        spinSpeed: 0.12,
        entrance: 'popSpring',
      });
    } else if (mode === 'Tube3D') {
      addLayerToSelectedBeat({
        kind: 'model3d',
        name: 'Sculpted Tube 3D',
        assembly3d: 'Tube3D',
        tubePoints: [
          { x: -0.55, y: -0.35, z: 0.15 },
          { x: -0.18, y: 0.32, z: 0.38 },
          { x: 0.22, y: -0.22, z: -0.32 },
          { x: 0.56, y: 0.36, z: 0.1 },
        ],
        tubeRadius: 0.068,
        tubeTaper: 0.22,
        geometrySegments: 48,
        primitiveColor: accentHex,
        material3d: 'brushedMetal',
        widthPct: 48,
        rot3dX: 12,
        rot3dY: -14,
        spinSpeed: 0.15,
        entrance: 'popSpring',
      });
    } else {
      addLayerToSelectedBeat({
        kind: 'model3d',
        name: 'Point Cloud 3D',
        assembly3d: 'VoxelSwarm3D',
        particleShape3d: 'dot',
        particleCount: 240,
        particleSize: 0.024,
        pointSamplingMode: 'poisson',
        pointFresnelBoost: 0.65,
        depthFade: 0.35,
        swarmSource: 'primitive',
        swarmFormation: 'sphere',
        swarmTargetShape: 'sphere',
        particlePalette: [accentHex, secondaryHex],
        widthPct: 50,
        rot3dX: 8,
        rot3dY: -12,
        spinSpeed: 0.18,
        entrance: 'focusPull',
      });
    }
    setInspectorTab('properties');
  };

  const handleInsertStarterThing = (recipeId: string) => {
    const { thingDef, layer } = instantiateStarterThing(recipeId, currentBeat.id);
    mutateDoc('insert_starter_thing', `Inserted 3D Thing "${thingDef.name}"`, (d) => {
      const existingDefs = d.thingDefinitions ?? [];
      const nextDefs = existingDefs.some((def) => def.id === thingDef.id)
        ? existingDefs.map((def) => (def.id === thingDef.id ? thingDef : def))
        : [...existingDefs, thingDef];
      return {
        ...d,
        thingDefinitions: nextDefs,
        beats: d.beats.map((b) =>
          b.id === currentBeat.id ? { ...b, layers: [...b.layers, layer] } : b,
        ),
      };
    });
    selectLayer(layer.id);
    setInspectorTab('properties');
  };

  const handleAddProceduralAsset3d = (assetId: string, label: string) => {
    addLayerToSelectedBeat({
      kind: 'model3d',
      name: label,
      assembly3d: 'Asset3D',
      asset: assetId,
      material3d: 'pixarSoftClay',
      widthPct: 48,
      rot3dX: 10,
      rot3dY: -18,
      spinSpeed: 0.08,
      entrance: 'popSpring',
    });
    setInspectorTab('properties');
  };

  const handleAddProceduralWorld3d = (sceneId: string, label: string) => {
    addLayerToSelectedBeat({
      kind: 'model3d',
      name: label,
      assembly3d: 'Scene3D',
      scene: sceneId,
      widthPct: 84,
      heightScale: 1.2,
      rot3dX: 8,
      rot3dY: 0,
      spinSpeed: 0,
      entrance: 'focusPull',
    });
    setInspectorTab('properties');
  };

  const handleAddWidget = (widgetKind: CardWidgetKind) => {
    // Editable-by-default: seed the widget's own data model up front (same
    // defaults the Inspector edits) instead of relying on renderer fallbacks,
    // and land on Properties so every field is immediately tweakable.
    addLayerToSelectedBeat({
      kind: 'widget',
      name: widgetKind,
      widgetKind,
      widgetData: getDefaultWidgetData(widgetKind),
      widthPct: 80,
      entrance: 'slideUp',
    });
    setInspectorTab('properties');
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
                style={{ height: '24px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
                onClick={() => window.dispatchEvent(new CustomEvent('m2m:open-skill-picker'))}
                title="Switch active Taste Skill"
              >
                Switch
              </button>
              <button
                type="button"
                className="m2m-btn m2m-btn-primary"
                style={{ height: '24px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
                onClick={() => setDetailSkill(activeSkill)}
                title="Inspect Skill Kit or add a new AI component"
              >
                <Plus size={11} /> Add Component
              </button>
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
            <span>Stamp color mode</span>
            <select aria-label="Stamp color mode" value={stampColorMode} onChange={(e) => setStampColorMode(e.target.value as SkillColorMode)} style={{ marginLeft: 'auto', maxWidth: 120 }}>
              <option value="auto">Auto (stage)</option><option value="light">Light</option><option value="dark">Dark</option>
            </select>
          </label>
          {stampError && <p role="alert" className="m2m-vector-hint" style={{ color: 'var(--m2m-danger-text)' }}>{stampError}</p>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            {activeSkill.components.map((recipe) => (
              <SkillComponentPreviewCard
                key={recipe.id}
                recipe={recipe}
                surfaceBg={activeSkillPalette.surface}
                cardBg={activeSkillPalette.card}
                ink={activeSkillPalette.ink}
                mutedInk={activeSkillPalette.mutedInk ?? activeSkill.palette.mutedInk}
                border={activeSkillPalette.border ?? activeSkill.palette.border}
                accent={activeSkillPalette.accent}
                secondary={activeSkillPalette.secondary ?? activeSkill.palette.secondary}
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

        {/* 2b. 3D Studio & Procedural Recipes */}
        <div
          data-testid="palette-3d-studio-recipes"
          style={{
            marginTop: '10px',
            padding: '10px',
            borderRadius: 'var(--m2m-radius-md)',
            border: '1px solid var(--m2m-border-subtle)',
            background: 'var(--m2m-bg-inset)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <span className="m2m-label" style={{ margin: 0 }}>
            <Cpu size={11} style={{ verticalAlign: 'middle' }} /> 3D STUDIO &amp; PROCEDURAL RECIPES
          </span>

          {/* Curved & Extruded 3D */}
          <div>
            <div className="m2m-label" style={{ marginBottom: '5px' }}>CURVED &amp; EXTRUDED 3D</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' }}>
              {(
                [
                  ['Sheet3D', 'Sheet 3D'],
                  ['Extrude3D', 'Extrude 3D'],
                  ['Lathe3D', 'Lathe 3D'],
                  ['Tube3D', 'Tube 3D'],
                  ['PointCloud3D', 'Point Cloud 3D'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className="m2m-btn"
                  style={{ justifyContent: 'flex-start', fontSize: '11px' }}
                  onClick={() => handleAddCurvedOrExtruded3d(mode)}
                >
                  <Cuboid size={12} /> {label}
                </button>
              ))}
            </div>
          </div>

          {/* Multi-Part 3D Things */}
          <div>
            <div className="m2m-label" style={{ marginBottom: '5px' }}>
              MULTI-PART 3D THINGS ({STARTER_THING_CATALOG.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              {STARTER_THING_CATALOG.map((thing) => {
                const meta = STARTER_THING_META[thing.id];
                return (
                  <button
                    key={thing.id}
                    type="button"
                    className="m2m-btn"
                    style={{
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: '11px',
                      height: 'auto',
                      padding: '6px 8px',
                      textAlign: 'left',
                    }}
                    onClick={() => handleInsertStarterThing(thing.id)}
                    title={meta?.tagline ?? thing.name}
                  >
                    <span style={{ display: 'flex', flexDirection: 'column', gap: '1px', minWidth: 0 }}>
                      <span style={{ fontWeight: 600, color: 'var(--m2m-text-primary)' }}>{thing.name}</span>
                      {meta?.tagline && (
                        <span
                          style={{
                            fontSize: '10px',
                            color: 'var(--m2m-text-secondary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {meta.tagline}
                        </span>
                      )}
                    </span>
                    <Plus size={12} style={{ flexShrink: 0, color: 'var(--m2m-accent)' }} />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Procedural Assets & Worlds */}
          <div>
            <div className="m2m-label" style={{ marginBottom: '5px' }}>PROCEDURAL ASSETS &amp; WORLDS</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' }}>
              {(
                [
                  ['tree.oak', 'Oak Tree'],
                  ['tree.pine', 'Pine Tree'],
                  ['fruit.apple', 'Fruit'],
                  ['car.coupe', 'Car Coupe'],
                  ['building.tower', 'Tower'],
                  ['vessels.tree', 'Vessels'],
                  ['organ.heart', 'Heart Organ'],
                  ['character.hero', 'Character'],
                ] as const
              ).map(([assetId, label]) => (
                <button
                  key={assetId}
                  type="button"
                  className="m2m-btn"
                  style={{ justifyContent: 'flex-start', fontSize: '11px' }}
                  onClick={() => handleAddProceduralAsset3d(assetId, label)}
                >
                  <Box size={12} /> {label}
                </button>
              ))}
              <button
                type="button"
                className="m2m-btn"
                style={{ justifyContent: 'flex-start', fontSize: '11px' }}
                onClick={() => handleAddProceduralWorld3d('city.night', 'City World')}
              >
                <Globe size={12} /> City World
              </button>
              <button
                type="button"
                className="m2m-btn"
                style={{ justifyContent: 'flex-start', fontSize: '11px' }}
                onClick={() => handleAddProceduralWorld3d('forest.dawn', 'Forest World')}
              >
                <Globe size={12} /> Forest World
              </button>
            </div>
          </div>
        </div>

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
              style={{ justifyContent: 'flex-start', fontSize: 'var(--m2m-font-md)' }}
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
            <button key={id} type="button" className="m2m-btn" style={{ justifyContent: 'flex-start', fontSize: 'var(--m2m-font-md)' }} onClick={() => handleAddVector(id as 'path' | 'circle' | 'star' | 'wave' | 'spiral' | 'ring', label)}>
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

      {/* 6. Custom blank canvases: fully editable starting points (no preset slop) */}
      <div data-testid="palette-custom-section">
        <span className="m2m-label">
          <Plus size={11} style={{ verticalAlign: 'middle' }} /> CUSTOM · BLANK &amp; EDITABLE
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '6px' }}>
          <button type="button" className="m2m-btn" style={{ justifyContent: 'flex-start', fontSize: 'var(--m2m-font-md)' }} onClick={() => { addLayerToSelectedBeat({ kind: 'duplicator', name: 'Custom Duplicator', duplicatorDistribution: 'grid', duplicatorColumns: 3, duplicatorItems: [{ label: 'One' }, { label: 'Two' }, { label: 'Three' }], widthPct: 60, entrance: 'popSpring' }); setInspectorTab('properties'); }}>
            <Plus size={12} /> Duplicator
          </button>
          <button type="button" className="m2m-btn" style={{ justifyContent: 'flex-start', fontSize: 'var(--m2m-font-md)' }} onClick={() => { addLayerToSelectedBeat({ kind: 'icon', name: 'Custom Icon', iconSlug: 'lucide:sparkles', widthPct: 18, entrance: 'popSpring' }); setInspectorTab('properties'); }}>
            <Plus size={12} /> Icon
          </button>
          <button type="button" className="m2m-btn" style={{ justifyContent: 'flex-start', fontSize: 'var(--m2m-font-md)' }} onClick={() => { addLayerToSelectedBeat({ kind: 'cursor', name: 'Custom Cursor', widthPct: 6, entrance: 'none' }); setInspectorTab('properties'); }}>
            <Plus size={12} /> Cursor
          </button>
          <button type="button" className="m2m-btn" style={{ justifyContent: 'flex-start', fontSize: 'var(--m2m-font-md)' }} onClick={() => { addLayerToSelectedBeat({ kind: 'connector', name: 'Custom Connector', widthPct: 40, connectorPulse: true, connectorWidthPx: 3, entrance: 'none' }); setInspectorTab('properties'); }}>
            <Plus size={12} /> Connector
          </button>
          <button type="button" className="m2m-btn" style={{ justifyContent: 'flex-start', fontSize: 'var(--m2m-font-md)' }} onClick={() => { addLayerToSelectedBeat({ kind: 'model3d', name: 'Custom Shader Stage', assembly3d: 'ShaderStage3D', shaderPreset: 'liquidChrome', shaderIntensity: 1, shaderSpeed: 1, widthPct: 50, entrance: 'focusPull' }); setInspectorTab('properties'); }}>
            <Plus size={12} /> Shader Stage
          </button>
          <button type="button" className="m2m-btn" style={{ justifyContent: 'flex-start', fontSize: 'var(--m2m-font-md)' }} onClick={() => { addLayerToSelectedBeat({ kind: 'model3d', name: 'Custom Group 3D', assembly3d: 'Group3D', widthPct: 48, entrance: 'popSpring', parts3d: [{ id: 'custom-part-1', kind: 'Pivot3D', position: [0, 0, 0], pivot: [0, 0, 0] }, { id: 'custom-part-2', parentPartId: 'custom-part-1', kind: 'Sheet3D', geometryPathData: 'M 0 0 L 70 15 L 60 75 L 0 40 Z' }] }); setInspectorTab('properties'); }}>
            <Plus size={12} /> Group 3D Rig
          </button>
        </div>
        <p className="m2m-vector-hint">Blank starting points with every field editable in Properties — distribution, items, targets, shader and rig parts included. Save any selection as a reusable component above.</p>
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
                    fontSize: 'var(--m2m-font-sm)',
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
                    style={{ height: '24px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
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
                    style={{ height: '24px', padding: '0 8px', fontSize: 'var(--m2m-font-sm)', fontWeight: 700 }}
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
              {savableComponentLayers.length > 0 && (
                <button
                  type="button"
                  className="m2m-btn"
                  style={{ height: '22px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
                  onClick={handleSaveSelectedAsComponent}
                >
                  {savableComponentLayers.length > 1
                    ? `Save Group (${savableComponentLayers.length})`
                    : 'Save Selected'}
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
                    style={{ height: '24px', padding: '0 8px', fontSize: 'var(--m2m-font-sm)' }}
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
            <div style={{ fontSize: 'var(--m2m-font-md)', color: 'var(--m2m-text-muted)' }}>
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

      {slotPrompt && (
        <div
          className="m2m-modal-backdrop"
          role="dialog"
          aria-label={`Fill slots for ${slotPrompt.recipe.name}`}
          style={{ zIndex: 1200 }}
          onClick={() => setSlotPrompt(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(420px, 92vw)', background: 'var(--m2m-sunk)', border: '1px solid var(--m2m-border-subtle)',
              borderRadius: 14, padding: 16, display: 'flex', flexDirection: 'column', gap: 10, color: 'var(--m2m-text-primary)',
            }}
          >
            <strong style={{ fontSize: 13 }}>Fill text for “{slotPrompt.recipe.name}”</strong>
            <span style={{ fontSize: 11, opacity: 0.7 }}>
              This component has {slotPrompt.slots.length} slot{slotPrompt.slots.length === 1 ? '' : 's'}. What you type lands on the stage — no leftover {'{{tokens}}'}.
            </span>
            {slotPrompt.slots.map((slot) => (
              <label key={slot} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
                <span style={{ textTransform: 'capitalize', opacity: 0.8 }}>{slot}</span>
                <input
                  value={slotPrompt.values[slot] ?? ''}
                  onChange={(e) =>
                    setSlotPrompt((p) => (p ? { ...p, values: { ...p.values, [slot]: e.target.value } } : p))
                  }
                  style={{
                    background: 'var(--m2m-sunk)', border: '1px solid var(--m2m-border-subtle)',
                    borderRadius: 8, padding: '7px 9px', fontSize: 12, color: 'inherit', outline: 'none',
                  }}
                  autoFocus={slot === slotPrompt.slots[0]}
                />
              </label>
            ))}
            {stampError && <p role="alert" style={{ color: 'var(--m2m-danger-text)', fontSize: 11 }}>{stampError}</p>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
              <button type="button" className="m2m-btn" onClick={() => setSlotPrompt(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="m2m-btn"
                style={{ background: 'var(--m2m-brand)', color: 'var(--m2m-text-on-brand)', border: 'none' }}
                onClick={confirmSlotPrompt}
              >
                Add to stage
              </button>
            </div>
          </div>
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
          onSkillDeleted={(skillId) => {
            removeSkillFromLibrary(skillId);
            setDetailSkill(null);
            setSkillRevision((r) => r + 1);
          }}
          onRequestDelete={deletion.request}
          onApplyToProject={(sk) => {
            mutateDoc('apply_taste_skill', `Applied Taste Skill "${sk.name}"`, (doc) =>
              applyTasteSkillToDoc(doc, sk)
            );
            setSkillRevision((r) => r + 1);
          }}
        />
      )}
      {deletion.modal}
    </div>
  );
};
