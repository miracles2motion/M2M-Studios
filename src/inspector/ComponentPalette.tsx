import React, { useRef } from 'react';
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
  Shapes,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import {
  cardWidgetKindSchema,
  type CardWidgetKind,
  type DioramaAssemblyKind,
  type Material3DPreset,
  type ShapeKind,
} from '../types/motionDoc';

const FEATURED_3D_ITEMS: Array<{
  assembly: DioramaAssemblyKind;
  label: string;
  material: Material3DPreset;
}> = [
  { assembly: 'ExtrudedText3D', label: '3D Beveled Text', material: 'pixarSoftClay' },
  { assembly: 'FocusCoreDome', label: 'Focus Core Dome', material: 'pixarSoftClay' },
  { assembly: 'SdfHardwarePod', label: 'SDF Hardware Pod', material: 'glossyVinylToy' },
  { assembly: 'SdfMetaballSculpture', label: 'SDF Metaballs', material: 'pixarSoftClay' },
  { assembly: 'SdfMonolithDevice', label: 'SDF Monolith', material: 'brushedMetal' },
  { assembly: 'ExpressiveClayOrb', label: 'Pixar Clay Mascot', material: 'pixarSoftClay' },
  { assembly: 'ClayDominoChain', label: '3D Domino Chain', material: 'pixarSoftClay' },
  { assembly: 'Tower3DBars', label: '3D Bar Towers', material: 'glossyVinylToy' },
  { assembly: 'BouncingMarblesScatter', label: '3D Marbles', material: 'glossyVinylToy' },
  { assembly: 'Vault3DSafe', label: '3D Vault Safe', material: 'brushedMetal' },
  { assembly: 'RocketStage3D', label: '3D Stage Rocket', material: 'pixarSoftClay' },
  { assembly: 'ClockworkGears3D', label: '3D Clockwork Gears', material: 'brushedMetal' },
  { assembly: 'CoinStack3D', label: '3D Coin Stack', material: 'brushedMetal' },
  { assembly: 'ToggleSwitch3D', label: '3D Tactile Toggle', material: 'pixarSoftClay' },
  { assembly: 'BalanceScale3D', label: '3D Balance Scale', material: 'brushedMetal' },
  { assembly: 'MagnetAttract3D', label: '3D Magnet Pull', material: 'glossyVinylToy' },
  { assembly: 'FunnelDrop3D', label: '3D Glass Funnel', material: 'frostedGlass' },
  { assembly: 'FloatingIslandPedestal', label: '3D Orbit Pedestal', material: 'pixarSoftClay' },
];

export const ComponentPalette: React.FC = () => {
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const glbInputRef = useRef<HTMLInputElement | null>(null);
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

  if (!activeProject) return null;
  const currentBeat =
    activeProject.doc.beats.find((b) => b.id === selectedBeatId) ?? activeProject.doc.beats[0];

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

  const handleAdd3D = (
    assembly3d: DioramaAssemblyKind,
    label: string,
    material3d: Material3DPreset
  ) => {
    const created = addLayerToSelectedBeat({
      kind: 'model3d',
      name: label,
      assembly3d,
      material3d,
      text3dContent: assembly3d === 'ExtrudedText3D' ? 'STUDIO' : undefined,
      widthPct: 58,
      spinSpeed: 0,
      squashIntensity: 0,
      entrance: 'none',
    });
    if (created) {
      setInspectorTab('properties');
    }
  };

  const handleUploadGlbModel = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      addLayerToSelectedBeat({
        kind: 'model3d',
        name: file.name.slice(0, 24),
        assembly3d: 'CustomGlb',
        material3d: 'pixarSoftClay',
        glbDataUrl: dataUrl,
        widthPct: 58,
        spinSpeed: 0,
        squashIntensity: 0,
        entrance: 'none',
      });
      setInspectorTab('properties');
    };
    reader.readAsDataURL(file);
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

      {/* 2. Volumetric 3D Pixar-Clay, SDF Hardware, Text3D & Custom .glb */}
      <div>
        <span className="m2m-label">
          <Cuboid size={11} style={{ verticalAlign: 'middle' }} /> 3D CLAY, SDF HARDWARE & TEXT3D ({FEATURED_3D_ITEMS.length})
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '6px' }}>
          {FEATURED_3D_ITEMS.map((item) => (
            <button
              key={item.assembly}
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
              onClick={() => handleAdd3D(item.assembly, item.label, item.material)}
              title={`Drop ${item.label} onto 3D WebGL2 Stage`}
            >
              <Cuboid size={12} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {item.label}
              </span>
            </button>
          ))}
        </div>

        <input
          ref={glbInputRef}
          type="file"
          accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
          style={{ display: 'none' }}
          onChange={handleUploadGlbModel}
        />
        <button
          type="button"
          className="m2m-btn"
          style={{ width: '100%', marginTop: '6px', fontSize: '12px' }}
          onClick={() => glbInputRef.current?.click()}
        >
          <Upload size={13} /> Upload Custom .glb / .gltf 3D Model
        </button>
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
    </div>
  );
};
