import React, { useRef } from 'react';
import {
  ArrowUp,
  ArrowDown,
  BarChart3,
  Box,
  Hash,
  Image as ImageIcon,
  Layers,
  Shapes,
  Trash2,
  Type,
} from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import { cardWidgetKindSchema, type CardWidgetKind, type ShapeKind } from '../types/motionDoc';

export const ComponentPalette: React.FC = () => {
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const selectedLayerId = useStudioStore((s) => s.selectedLayerId);
  const selectLayer = useStudioStore((s) => s.selectLayer);
  const setEditingLayerId = useStudioStore((s) => s.setEditingLayerId);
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
    const created = addLayerToSelectedBeat({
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
    if (created) setEditingLayerId(created.id);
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

      {/* 2. Shapes, Pointers & Custom Brand Image */}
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

      {/* 3. All 20 Choreographed Motion Widgets */}
      <div>
        <span className="m2m-label">
          <BarChart3 size={11} style={{ verticalAlign: 'middle' }} /> MOTION WIDGETS ({widgetOptions.length})
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          {widgetOptions.map((wk) => (
            <button
              key={wk}
              type="button"
              className="m2m-btn"
              style={{
                justifyContent: 'flex-start',
                fontSize: '11px',
                padding: '0 8px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              onClick={() => handleAddWidget(wk)}
              title={`Drop ${wk} onto canvas`}
            >
              + {wk}
            </button>
          ))}
        </div>
      </div>

      {/* 4. Active Beat Scene-Graph Layer Stack */}
      {currentBeat && (
        <div>
          <span className="m2m-label">
            <Layers size={11} style={{ verticalAlign: 'middle' }} /> LAYERS ON THIS BEAT ({currentBeat.layers.length})
          </span>
          {currentBeat.layers.length === 0 ? (
            <div style={{ fontSize: '11.5px', color: 'var(--m2m-text-muted)' }}>
              No layers yet — tap any component above or double-tap the canvas.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              {currentBeat.layers.map((lyr) => {
                const sel = lyr.id === selectedLayerId;
                return (
                  <div
                    key={lyr.id}
                    onClick={() => selectLayer(lyr.id)}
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
                    <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <strong className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-muted)' }}>
                        [{lyr.kind}]
                      </strong>{' '}
                      {lyr.name}
                    </div>
                    {sel && (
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
