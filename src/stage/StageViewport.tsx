import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  Copy,
  Edit3,
  Eye,
  Grid,
  Layers,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { ensureCustomFontLoaded, resolveStageFontStack } from '../fonts/fontRegistry';
import { useStudioStore } from '../store/studioStore';
import {
  resolvePixelDimensions,
  type BeatNode,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';
import { clamp, easeOutQuint, monotoneSpline, posterizeTime, springEval } from './physics';
import { StageBackgroundRenderer } from './StageBackgroundRenderer';
import { resolveAccessibleStagePalette, type AccessibleStagePalette } from './stageContrast';
import { computeBeatTransitionStyle } from './transitions';
import { MotionWidgetCard } from './widgets/MotionWidgets';

interface StageViewportProps {
  compact?: boolean;
}

export function renderStyledTextMarkup(text: string, accentColor: string): React.ReactNode[] {
  const lines = text.split('/').map((s) => s.trim());
  const out: React.ReactNode[] = [];

  lines.forEach((line, lineIdx) => {
    const tokens = line.split(/(\*[^*]+\*|~[^~]+~)/g).filter(Boolean);
    tokens.forEach((tok, tokIdx) => {
      if (tok.startsWith('*') && tok.endsWith('*')) {
        out.push(
          <span key={`${lineIdx}-${tokIdx}`} style={{ color: accentColor, fontWeight: 'inherit' }}>
            {tok.slice(1, -1)}
          </span>
        );
      } else if (tok.startsWith('~') && tok.endsWith('~')) {
        out.push(
          <span
            key={`${lineIdx}-${tokIdx}`}
            style={{
              textDecoration: 'underline',
              textDecorationColor: accentColor,
              textUnderlineOffset: '0.16em',
              textDecorationThickness: '0.09em',
            }}
          >
            {tok.slice(1, -1)}
          </span>
        );
      } else {
        out.push(<React.Fragment key={`${lineIdx}-${tokIdx}`}>{tok}</React.Fragment>);
      }
    });
    if (lineIdx < lines.length - 1) {
      out.push(<br key={`br-${lineIdx}`} />);
    }
  });
  return out;
}

export function computeLayerEntranceTransform(
  layer: StageLayer,
  localTimeSec: number,
  isPlaying: boolean
): { opacity: number; dxPx: number; dyPx: number; scaleMul: number; blurPx: number; clipInsetPct: number } {
  if (!isPlaying) {
    return { opacity: layer.opacity, dxPx: 0, dyPx: 0, scaleMul: 1, blurPx: 0, clipInsetPct: 0 };
  }
  const tRel = localTimeSec - layer.delaySec;
  if (tRel <= 0) {
    return layer.entrance === 'none'
      ? { opacity: layer.opacity, dxPx: 0, dyPx: 0, scaleMul: 1, blurPx: 0, clipInsetPct: 0 }
      : { opacity: 0, dxPx: 0, dyPx: 14, scaleMul: 0.94, blurPx: 6, clipInsetPct: 100 };
  }

  const u = clamp(tRel / 0.52, 0, 1);
  const eased = easeOutQuint(u);
  const sp = clamp(springEval(tRel, { stiffness: 230, damping: 19 }), 0, 1.15);

  switch (layer.entrance) {
    case 'none':
      return { opacity: layer.opacity, dxPx: 0, dyPx: 0, scaleMul: 1, blurPx: 0, clipInsetPct: 0 };
    case 'wordBlurRise':
      return {
        opacity: layer.opacity * eased,
        dxPx: 0,
        dyPx: (1 - eased) * 18,
        scaleMul: 1,
        blurPx: (1 - eased) * 7,
        clipInsetPct: 0,
      };
    case 'editorialMaskSlide':
      return {
        opacity: layer.opacity,
        dxPx: 0,
        dyPx: (1 - eased) * 22,
        scaleMul: 1,
        blurPx: 0,
        clipInsetPct: Math.round((1 - eased) * 100),
      };
    case 'scaleSnapLock':
    case 'popSpring':
      return {
        opacity: layer.opacity * clamp(u * 2.2, 0, 1),
        dxPx: 0,
        dyPx: 0,
        scaleMul: 0.84 + 0.16 * sp,
        blurPx: 0,
        clipInsetPct: 0,
      };
    case 'focusPull':
      return {
        opacity: layer.opacity * clamp(u * 1.6, 0, 1),
        dxPx: 0,
        dyPx: 0,
        scaleMul: 1.04 - 0.04 * eased,
        blurPx: (1 - eased) * 11,
        clipInsetPct: 0,
      };
    case 'slideLeft':
      return {
        opacity: layer.opacity * eased,
        dxPx: (1 - sp) * -36,
        dyPx: 0,
        scaleMul: 1,
        blurPx: 0,
        clipInsetPct: 0,
      };
    case 'slideRight':
      return {
        opacity: layer.opacity * eased,
        dxPx: (1 - sp) * 36,
        dyPx: 0,
        scaleMul: 1,
        blurPx: 0,
        clipInsetPct: 0,
      };
    case 'slideUp':
      return {
        opacity: layer.opacity * eased,
        dxPx: 0,
        dyPx: (1 - sp) * 32,
        scaleMul: 1,
        blurPx: 0,
        clipInsetPct: 0,
      };
  }
}

export function StageLayerVisual({
  layer,
  doc,
  palette,
  mu,
  localTimeSec,
  localProgress,
  isPlaying,
  isEditing,
  onCommitInlineText,
  onEndInlineEdit,
}: {
  layer: StageLayer;
  doc: MotionDoc;
  palette: AccessibleStagePalette;
  mu: number;
  localTimeSec: number;
  localProgress: number;
  isPlaying: boolean;
  isEditing: boolean;
  onCommitInlineText?: (nextText: string) => void;
  onEndInlineEdit?: () => void;
}) {
  const toneColor =
    layer.colorTone === 'accent'
      ? palette.fgAccent
      : layer.colorTone === 'secondary'
      ? palette.fgSecondary
      : layer.colorTone === 'custom' && layer.customColor
      ? layer.customColor
      : palette.fgPrimary;

  if (layer.kind === 'text') {
    const roleKind =
      layer.textRole === 'monoLabel'
        ? 'mono'
        : layer.textRole === 'subtitle' || layer.textRole === 'caption'
        ? 'body'
        : 'display';
    const stack = resolveStageFontStack(doc.typography.archetype, roleKind, doc.brandKit.customFontName);
    const fontPx = Math.max(11, layer.fontSizeMu * mu);

    if (isEditing) {
      return (
        <textarea
          autoFocus
          defaultValue={layer.text ?? ''}
          rows={Math.max(2, (layer.text ?? '').split('/').length + 1)}
          onBlur={(e) => {
            onCommitInlineText?.(e.target.value);
            onEndInlineEdit?.();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === 'Enter')) {
              e.currentTarget.blur();
            }
            e.stopPropagation();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            width: '100%',
            background: palette.isDarkStage ? 'rgba(10,12,20,0.82)' : 'rgba(255,255,255,0.92)',
            color: toneColor,
            fontFamily: stack.fontFamily,
            fontSize: `${fontPx}px`,
            fontWeight: layer.fontWeight,
            letterSpacing: stack.letterSpacing,
            lineHeight: stack.lineHeight,
            textAlign: layer.align,
            border: `2px solid ${palette.fgAccent}`,
            borderRadius: '8px',
            padding: '6px 8px',
            outline: 'none',
            resize: 'none',
          }}
        />
      );
    }

    return (
      <div
        style={{
          width: '100%',
          fontFamily: stack.fontFamily,
          fontSize: `${fontPx}px`,
          fontWeight: layer.fontWeight,
          letterSpacing: stack.letterSpacing,
          lineHeight: stack.lineHeight,
          textAlign: layer.align,
          color: toneColor,
          textShadow:
            doc.typography.enableText3DHero && layer.textRole === 'hero'
              ? `0 2px 0 ${palette.fgAccent}88, 0 8px 22px rgba(0,0,0,0.3)`
              : undefined,
          wordBreak: 'break-word',
        }}
      >
        {renderStyledTextMarkup(layer.text || 'Double-tap to edit text', palette.fgAccent)}
      </div>
    );
  }

  if (layer.kind === 'metric') {
    const stack = resolveStageFontStack(doc.typography.archetype, 'display', doc.brandKit.customFontName);
    const valStr = layer.metricValue || '94%';
    // Deterministic count-up if playing
    let displayVal = valStr;
    if (isPlaying && layer.countUp) {
      const match = valStr.match(/^([+-]?)(\d+(?:\.\d+)?)(.*)$/);
      if (match) {
        const [, sign, numPart, suffix] = match;
        const target = parseFloat(numPart);
        const decimals = numPart.includes('.') ? numPart.split('.')[1].length : 0;
        const current = target * easeOutQuint(clamp(localProgress * 1.5, 0, 1));
        displayVal = `${sign}${current.toFixed(decimals)}${suffix}`;
      }
    }
    return (
      <div style={{ width: '100%', textAlign: layer.align }}>
        <div
          style={{
            fontFamily: stack.fontFamily,
            fontSize: `${Math.max(20, layer.fontSizeMu * mu)}px`,
            fontWeight: 800,
            lineHeight: 0.98,
            letterSpacing: '-0.04em',
            fontVariantNumeric: 'tabular-nums',
            color: palette.fgAccent,
          }}
        >
          {displayVal}
        </div>
        {layer.metricLabel && (
          <div
            style={{
              marginTop: `${Math.max(4, mu * 1.1)}px`,
              fontSize: `${Math.max(10, mu * 3.1)}px`,
              color: palette.fgSecondary,
              fontWeight: 500,
            }}
          >
            {layer.metricLabel}
          </div>
        )}
      </div>
    );
  }

  if (layer.kind === 'widget') {
    return (
      <MotionWidgetCard
        kind={layer.widgetKind ?? 'DualRailEasing'}
        title={layer.widgetTitle}
        localProgress={localProgress}
        localTimeSec={localTimeSec}
        palette={palette}
        mu={mu}
        puppetWarp={layer.puppetWarp}
      />
    );
  }

  if (layer.kind === 'shape') {
    const sk = layer.shapeKind ?? 'pillLine';
    if (sk === 'pillLine') {
      return (
        <div
          style={{
            width: '100%',
            height: `${Math.max(4, mu * 1.1)}px`,
            borderRadius: '999px',
            background: toneColor,
          }}
        />
      );
    }
    if (sk === 'circleOrb') {
      const d = Math.max(36, mu * 18);
      return (
        <div
          style={{
            width: `${d}px`,
            height: `${d}px`,
            margin: '0 auto',
            borderRadius: '50%',
            background:
              layer.fillMode === 'outline'
                ? 'transparent'
                : `radial-gradient(circle at 35% 30%, ${toneColor}CC, ${toneColor}22)`,
            border: layer.fillMode === 'outline' ? `2.5px solid ${toneColor}` : undefined,
          }}
        />
      );
    }
    if (sk === 'arrowRight') {
      return (
        <svg viewBox="0 0 120 36" style={{ width: '100%', height: `${Math.max(20, mu * 6)}px`, overflow: 'visible' }}>
          <line x1="4" y1="18" x2="104" y2="18" stroke={toneColor} strokeWidth="4" strokeLinecap="round" />
          <polyline
            points="90,6 108,18 90,30"
            fill="none"
            stroke={toneColor}
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    }
    if (sk === 'crosshair') {
      const sz = Math.max(26, mu * 8);
      return (
        <svg viewBox="0 0 40 40" style={{ width: `${sz}px`, height: `${sz}px`, display: 'block', margin: '0 auto' }}>
          <circle cx="20" cy="20" r="14" fill="none" stroke={toneColor} strokeWidth="2" />
          <line x1="20" y1="2" x2="20" y2="38" stroke={toneColor} strokeWidth="2" />
          <line x1="2" y1="20" x2="38" y2="20" stroke={toneColor} strokeWidth="2" />
        </svg>
      );
    }
    // frameBox / highlightBlock
    return (
      <div
        style={{
          width: '100%',
          minHeight: `${Math.max(44, mu * 14)}px`,
          borderRadius: `${Math.max(8, mu * 2.4)}px`,
          background:
            layer.fillMode === 'solid'
              ? `${toneColor}22`
              : layer.fillMode === 'glass'
              ? palette.cardBg
              : 'transparent',
          border: `2px solid ${toneColor}`,
          backdropFilter: layer.fillMode === 'glass' ? 'blur(10px)' : undefined,
        }}
      />
    );
  }

  if (layer.kind === 'logo') {
    const src = layer.logoDataUrl || doc.brandKit.customLogoDataUrl;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
        {src ? (
          <img
            src={src}
            alt={layer.logoCaption || doc.brandKit.name || 'Brand Logo'}
            style={{ maxHeight: `${Math.max(36, mu * 14)}px`, maxWidth: '100%', objectFit: 'contain' }}
          />
        ) : (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: '10px',
              border: `1.5px dashed ${palette.fgAccent}`,
              color: palette.fgSecondary,
              fontSize: `${Math.max(10, mu * 2.6)}px`,
              textAlign: 'center',
            }}
          >
            Upload Your Logo in Style Tab
          </div>
        )}
        {layer.logoCaption && (
          <span style={{ fontSize: `${Math.max(10, mu * 2.8)}px`, fontWeight: 600, color: palette.fgPrimary }}>
            {layer.logoCaption}
          </span>
        )}
      </div>
    );
  }

  return null;
}

export const StageViewport: React.FC<StageViewportProps> = ({ compact = false }) => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const selectedLayerId = useStudioStore((s) => s.selectedLayerId);
  const editingLayerId = useStudioStore((s) => s.editingLayerId);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const currentTimeSec = useStudioStore((s) => s.currentTimeSec);
  const safeZoneOverlay = useStudioStore((s) => s.safeZoneOverlay);

  const selectLayer = useStudioStore((s) => s.selectLayer);
  const setEditingLayerId = useStudioStore((s) => s.setEditingLayerId);
  const addLayerToSelectedBeat = useStudioStore((s) => s.addLayerToSelectedBeat);
  const updateSelectedLayer = useStudioStore((s) => s.updateSelectedLayer);
  const beginLayerDrag = useStudioStore((s) => s.beginLayerDrag);
  const updateLayerLive = useStudioStore((s) => s.updateLayerLive);
  const commitLayerDrag = useStudioStore((s) => s.commitLayerDrag);
  const duplicateSelectedLayer = useStudioStore((s) => s.duplicateSelectedLayer);
  const deleteSelectedLayer = useStudioStore((s) => s.deleteSelectedLayer);
  const togglePlaying = useStudioStore((s) => s.togglePlaying);
  const seekTo = useStudioStore((s) => s.seekTo);
  const stepPlayback = useStudioStore((s) => s.stepPlayback);
  const setSafeZoneOverlay = useStudioStore((s) => s.setSafeZoneOverlay);

  const stageWellRef = useRef<HTMLDivElement | null>(null);
  const stageCanvasRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 340, h: 604 });
  const [snapGuides, setSnapGuides] = useState<{ x50: boolean; y50: boolean }>({ x50: false, y50: false });

  // Active drag state ref for smooth 60fps pointer tracking
  const dragStateRef = useRef<{
    mode: 'move' | 'resize';
    beatId: string;
    layerId: string;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    startWidthPct: number;
    startScale: number;
    moved: boolean;
  } | null>(null);

  // Transport rAF loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      stepPlayback(dt);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, stepPlayback]);

  const doc = activeProject?.doc;
  const dims = useMemo(
    () => (doc ? resolvePixelDimensions(doc.format.aspectRatio, doc.format.resolutionTier) : { width: 1080, height: 1920 }),
    [doc]
  );

  useEffect(() => {
    if (doc?.brandKit.customFontName && doc?.brandKit.customFontDataUrl) {
      void ensureCustomFontLoaded(doc.brandKit.customFontName, doc.brandKit.customFontDataUrl);
    }
  }, [doc?.brandKit.customFontName, doc?.brandKit.customFontDataUrl]);

  // Fit fixed-aspect canvas inside the upper stage well (leaving room for the dedicated bottom transport bar!)
  useEffect(() => {
    const el = stageWellRef.current;
    if (!el) return;
    const computeFit = () => {
      const rect = el.getBoundingClientRect();
      const padX = compact ? 20 : 44;
      const padY = compact ? 16 : 28;
      const availW = Math.max(140, rect.width - padX);
      const availH = Math.max(140, rect.height - padY);
      const targetRatio = dims.width / dims.height;
      let w = availW;
      let h = w / targetRatio;
      if (h > availH) {
        h = availH;
        w = h * targetRatio;
      }
      setStageSize({ w: Math.round(w), h: Math.round(h) });
    };
    computeFit();
    const ro = new ResizeObserver(computeFit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [dims.width, dims.height, compact]);

  if (!doc) return null;

  const evalTimeSec = posterizeTime(currentTimeSec, doc.format.posterizeFps);
  const totalDuration = doc.beats.reduce((acc, b) => acc + b.durationSec, 0);

  // Locate active beat + beat starts for Fritsch-Carlson camera spline
  const beatMidTimes: number[] = [];
  const pitches: number[] = [];
  const yaws: number[] = [];
  const rolls: number[] = [];
  const zooms: number[] = [];

  let accT = 0;
  let beatStart = 0;
  let currentBeat: BeatNode = doc.beats[0];
  let beatIndex = 0;

  for (let i = 0; i < doc.beats.length; i++) {
    const b = doc.beats[i];
    beatMidTimes.push(accT + b.durationSec * 0.5);
    pitches.push(b.camera.pitchX);
    yaws.push(b.camera.yawY);
    rolls.push(b.camera.rollZ);
    zooms.push(b.camera.zoom);

    if (isPlaying) {
      if (evalTimeSec >= accT && evalTimeSec < accT + b.durationSec) {
        currentBeat = b;
        beatIndex = i;
        beatStart = accT;
      }
    } else if (b.id === selectedBeatId) {
      currentBeat = b;
      beatIndex = i;
      beatStart = accT;
    }
    accT += b.durationSec;
  }

  const localSec = isPlaying ? Math.max(0, evalTimeSec - beatStart) : currentBeat.durationSec * 0.55;
  const localProgress = clamp(localSec / Math.max(0.1, currentBeat.durationSec), 0, 1);

  const palette = resolveAccessibleStagePalette(doc);
  const mu = Math.min(stageSize.w, stageSize.h) / 100;

  // Monotone spline camera trajectory during playback, exact beat pose while editing
  const camPitch = isPlaying ? monotoneSpline(beatMidTimes, pitches, evalTimeSec) : currentBeat.camera.pitchX;
  const camYaw = isPlaying ? monotoneSpline(beatMidTimes, yaws, evalTimeSec) : currentBeat.camera.yawY;
  const camRoll = isPlaying ? monotoneSpline(beatMidTimes, rolls, evalTimeSec) : currentBeat.camera.rollZ;
  const camZoom = isPlaying ? monotoneSpline(beatMidTimes, zooms, evalTimeSec) : currentBeat.camera.zoom;

  const prevBeat = beatIndex > 0 ? doc.beats[beatIndex - 1] : null;
  const isLastBeat = beatIndex === doc.beats.length - 1;
  const transitionFrame = isPlaying
    ? computeBeatTransitionStyle(
        prevBeat ? prevBeat.transitionOut : null,
        !isLastBeat || doc.format.seamlessLoop ? currentBeat.transitionOut : null,
        localSec,
        currentBeat.durationSec
      )
    : { containerStyle: {}, floodProgress: 0 };

  const selectedLayer = currentBeat.layers.find((l) => l.id === selectedLayerId) ?? null;

  // Pointer Drag Handlers for Direct On-Canvas Freeform Manipulation
  const handleStagePointerMove = (e: React.PointerEvent) => {
    const drag = dragStateRef.current;
    const stageEl = stageCanvasRef.current;
    if (!drag || !stageEl) return;

    const rect = stageEl.getBoundingClientRect();
    const dxPct = ((e.clientX - drag.startClientX) / Math.max(1, rect.width)) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / Math.max(1, rect.height)) * 100;

    if (Math.abs(dxPct) > 0.3 || Math.abs(dyPct) > 0.3) {
      drag.moved = true;
    }

    if (drag.mode === 'move') {
      let nextX = clamp(drag.startX + dxPct, -15, 115);
      let nextY = clamp(drag.startY + dyPct, -15, 115);
      const snapX = Math.abs(nextX - 50) < 1.4;
      const snapY = Math.abs(nextY - 50) < 1.4;
      if (snapX) nextX = 50;
      if (snapY) nextY = 50;
      setSnapGuides({ x50: snapX, y50: snapY });
      updateLayerLive(drag.beatId, drag.layerId, {
        x: Number(nextX.toFixed(1)),
        y: Number(nextY.toFixed(1)),
      });
    } else {
      const nextWidth = clamp(drag.startWidthPct + dxPct * 1.6, 12, 95);
      updateLayerLive(drag.beatId, drag.layerId, {
        widthPct: Number(nextWidth.toFixed(1)),
      });
    }
  };

  const handleStagePointerUp = () => {
    const drag = dragStateRef.current;
    if (!drag) return;
    dragStateRef.current = null;
    setSnapGuides({ x50: false, y50: false });
    if (drag.moved) {
      commitLayerDrag(drag.mode === 'move' ? 'Moved layer on canvas' : 'Resized layer on canvas');
    } else {
      useStudioStore.setState({ dragStartDocSnapshot: null });
    }
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent) => {
    const stageEl = stageCanvasRef.current;
    if (!stageEl) return;
    const rect = stageEl.getBoundingClientRect();
    const clickX = clamp(((e.clientX - rect.left) / rect.width) * 100, 12, 88);
    const clickY = clamp(((e.clientY - rect.top) / rect.height) * 100, 12, 88);
    const created = addLayerToSelectedBeat({
      kind: 'text',
      name: 'Text Layer',
      text: 'Your *headline* here',
      textRole: 'title',
      x: Number(clickX.toFixed(1)),
      y: Number(clickY.toFixed(1)),
      widthPct: 76,
      align: 'center',
      fontSizeMu: 6.0,
      fontWeight: 700,
    });
    if (created) {
      setEditingLayerId(created.id);
    }
  };

  // Free-tier M2 watermark placement (strictly platform watermark, never injected into user story!)
  const watermarkPosStyle: React.CSSProperties =
    doc.watermark.position === 'bottomLeft'
      ? { bottom: '3.2%', left: '4.2%' }
      : doc.watermark.position === 'topRight'
      ? { top: '3.2%', right: '4.2%' }
      : { bottom: '3.2%', right: '4.2%' };

  const m2WatermarkSrc = palette.isDarkStage ? doc.brandKit.logos.white : doc.brandKit.logos.gradient;

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        background: 'var(--m2m-cinema-mat)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        userSelect: 'none',
      }}
    >
      {/* Top Non-Overlapping Stage Info Strip */}
      <div
        style={{
          height: compact ? '34px' : '40px',
          padding: compact ? '0 10px' : '0 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          <span className="m2m-badge m2m-mono">
            {doc.format.aspectRatio} · {dims.width}×{dims.height} · {doc.format.fps}fps
            {doc.format.posterizeFps > 0 ? ` (${doc.format.posterizeFps}p)` : ''}
          </span>
          {!compact && (
            <span className="m2m-badge">
              <Layers size={11} /> {doc.renderMode}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          {selectedLayer && !isPlaying && (
            <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
              {(selectedLayer.kind === 'text' || selectedLayer.kind === 'metric') && (
                <button
                  type="button"
                  className="m2m-btn"
                  style={{ height: '26px', padding: '0 8px', fontSize: '11px' }}
                  onClick={() =>
                    selectedLayer.kind === 'text'
                      ? setEditingLayerId(selectedLayer.id)
                      : undefined
                  }
                  title="Edit text directly on canvas"
                >
                  <Edit3 size={11} /> Edit
                </button>
              )}
              <button
                type="button"
                className="m2m-btn"
                style={{ height: '26px', padding: '0 7px', fontSize: '11px' }}
                onClick={() => updateSelectedLayer('Centered layer on stage', { x: 50, y: 50 })}
                title="Snap Layer to Stage Center (50%, 50%)"
              >
                <AlignCenter size={11} />
              </button>
              <button
                type="button"
                className="m2m-btn"
                style={{ height: '26px', padding: '0 7px', fontSize: '11px' }}
                onClick={duplicateSelectedLayer}
                title="Duplicate Selected Layer"
              >
                <Copy size={11} />
              </button>
              <button
                type="button"
                className="m2m-btn"
                style={{ height: '26px', padding: '0 7px', fontSize: '11px' }}
                onClick={deleteSelectedLayer}
                title="Delete Selected Layer"
              >
                <Trash2 size={11} />
              </button>
            </div>
          )}

          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{
              height: '26px',
              padding: '0 8px',
              fontSize: '11px',
              background: safeZoneOverlay !== 'none' ? 'var(--m2m-accent-soft)' : 'transparent',
            }}
            onClick={() =>
              setSafeZoneOverlay(safeZoneOverlay === 'none' ? 'reels' : safeZoneOverlay === 'reels' ? 'grid' : 'none')
            }
          >
            {safeZoneOverlay === 'grid' ? <Grid size={12} /> : <Eye size={12} />}
            <span>{safeZoneOverlay === 'none' ? 'Guides' : safeZoneOverlay === 'reels' ? 'Safe' : 'Thirds'}</span>
          </button>
        </div>
      </div>

      {/* Center Stage Well */}
      <div
        ref={stageWellRef}
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
        }}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) {
            selectLayer(null);
          }
        }}
      >
        <div
          ref={stageCanvasRef}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              selectLayer(null);
            }
          }}
          onDoubleClick={handleCanvasDoubleClick}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
          style={{
            position: 'relative',
            width: `${stageSize.w}px`,
            height: `${stageSize.h}px`,
            borderRadius: compact ? '10px' : '14px',
            boxShadow: 'var(--m2m-stage-frame-shadow)',
            overflow: 'hidden',
            perspective: '1100px',
            touchAction: 'none',
          }}
        >
          {/* 1. Live Procedural / Material / Shader / 3D World Ground */}
          <StageBackgroundRenderer
            doc={doc}
            palette={palette}
            timeSec={evalTimeSec}
            beatIndex={beatIndex}
            width={stageSize.w}
            height={stageSize.h}
          />

          {/* 2. Empty Blank Canvas Onboarding Hint (never shown during playback/export) */}
          {currentBeat.layers.length === 0 && !isPlaying && (
            <div
              style={{
                position: 'absolute',
                inset: '12%',
                border: `1.5px dashed ${palette.fgSecondary}55`,
                borderRadius: '14px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '10px',
                padding: '16px',
                textAlign: 'center',
                color: palette.fgSecondary,
                pointerEvents: 'auto',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ fontSize: `${Math.max(12, mu * 3.6)}px`, fontWeight: 700, color: palette.fgPrimary }}>
                Blank Motion Canvas
              </div>
              <div style={{ fontSize: `${Math.max(10.5, mu * 2.8)}px`, maxWidth: '240px', lineHeight: 1.4 }}>
                Double-tap anywhere to type, or drop Headlines, Metrics, Widgets & Shapes.
              </div>
              <button
                type="button"
                onClick={() => {
                  const created = addLayerToSelectedBeat({
                    kind: 'text',
                    name: 'Headline',
                    text: 'Click or drag *anywhere*',
                    textRole: 'hero',
                    x: 50,
                    y: 48,
                    widthPct: 80,
                    align: 'center',
                    fontSizeMu: 6.4,
                    fontWeight: 700,
                  });
                  if (created) setEditingLayerId(created.id);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '7px 13px',
                  borderRadius: '999px',
                  border: 'none',
                  background: palette.fgAccent,
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Plus size={13} /> Add Headline on Stage
              </button>
            </div>
          )}

          {/* 3. 6-DoF Rigged + Transition-Choreographed Freeform Layer Plane */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              transformStyle: 'preserve-3d',
              transform: `scale(${camZoom.toFixed(3)}) rotateX(${camPitch.toFixed(2)}deg) rotateY(${camYaw.toFixed(
                2
              )}deg) rotateZ(${camRoll.toFixed(2)}deg)`,
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                position: 'absolute',
                inset: 0,
                transformStyle: 'preserve-3d',
                ...transitionFrame.containerStyle,
              }}
            >
              {currentBeat.layers.map((layer) => {
                const isSelected = !isPlaying && layer.id === selectedLayerId;
                const isEditing = !isPlaying && layer.id === editingLayerId;
                const ent = computeLayerEntranceTransform(layer, localSec, isPlaying);

                // Optional continuous per-layer drift across the beat
                const driftDx = isPlaying && layer.motionTarget ? layer.motionTarget.dxPct * localProgress : 0;
                const driftDy = isPlaying && layer.motionTarget ? layer.motionTarget.dyPct * localProgress : 0;
                const driftScale = isPlaying && layer.motionTarget ? 1 + layer.motionTarget.dScale * localProgress : 1;
                const driftRot = isPlaying && layer.motionTarget ? layer.motionTarget.dRotDeg * localProgress : 0;

                const finalScale = layer.scale * ent.scaleMul * driftScale;
                const finalRot = layer.rotationDeg + driftRot;

                return (
                  <div
                    key={layer.id}
                    onPointerDown={(e) => {
                      if (isPlaying || isEditing) return;
                      e.stopPropagation();
                      selectLayer(layer.id);
                      if (layer.locked) return;
                      beginLayerDrag();
                      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                      dragStateRef.current = {
                        mode: 'move',
                        beatId: currentBeat.id,
                        layerId: layer.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        startX: layer.x,
                        startY: layer.y,
                        startWidthPct: layer.widthPct,
                        startScale: layer.scale,
                        moved: false,
                      };
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (layer.kind === 'text') {
                        setEditingLayerId(layer.id);
                      }
                    }}
                    style={{
                      position: 'absolute',
                      left: `${layer.x + driftDx}%`,
                      top: `${layer.y + driftDy}%`,
                      width: `${layer.widthPct}%`,
                      transform: `translate(-50%, -50%) translate3d(${ent.dxPx.toFixed(1)}px, ${ent.dyPx.toFixed(
                        1
                      )}px, ${layer.z}px) scale(${finalScale.toFixed(3)}) rotate(${finalRot.toFixed(1)}deg)`,
                      opacity: ent.opacity,
                      filter: ent.blurPx > 0.2 ? `blur(${ent.blurPx.toFixed(1)}px)` : undefined,
                      clipPath: ent.clipInsetPct > 0 ? `inset(0 0 ${ent.clipInsetPct}% 0)` : undefined,
                      outline: isSelected ? `2px solid ${palette.fgAccent}` : undefined,
                      outlineOffset: '4px',
                      borderRadius: '6px',
                      cursor: isPlaying ? 'default' : layer.locked ? 'not-allowed' : 'grab',
                      pointerEvents: 'auto',
                    }}
                  >
                    <StageLayerVisual
                      layer={layer}
                      doc={doc}
                      palette={palette}
                      mu={mu}
                      localTimeSec={localSec}
                      localProgress={localProgress}
                      isPlaying={isPlaying}
                      isEditing={isEditing}
                      onCommitInlineText={(nextText) =>
                        updateSelectedLayer('Edited text inline on canvas', { text: nextText })
                      }
                      onEndInlineEdit={() => setEditingLayerId(null)}
                    />

                    {/* Right-Edge Direct Width Resize Handle when Selected */}
                    {isSelected && !isEditing && !layer.locked && (
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          beginLayerDrag();
                          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                          dragStateRef.current = {
                            mode: 'resize',
                            beatId: currentBeat.id,
                            layerId: layer.id,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            startX: layer.x,
                            startY: layer.y,
                            startWidthPct: layer.widthPct,
                            startScale: layer.scale,
                            moved: false,
                          };
                        }}
                        title="Drag to resize layer width"
                        style={{
                          position: 'absolute',
                          right: '-7px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          width: '12px',
                          height: '22px',
                          borderRadius: '999px',
                          background: palette.fgAccent,
                          border: '2px solid #FFFFFF',
                          cursor: 'ew-resize',
                          boxShadow: '0 2px 6px rgba(0,0,0,0.35)',
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. Flood Shape-Morph Transition Overlay */}
          {transitionFrame.floodProgress > 0.01 && (
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: `${Math.hypot(stageSize.w, stageSize.h) * 1.15}px`,
                height: `${Math.hypot(stageSize.w, stageSize.h) * 1.15}px`,
                borderRadius: '50%',
                background: palette.fgAccent,
                transform: `translate(-50%, -50%) scale(${transitionFrame.floodProgress.toFixed(3)})`,
                opacity: 0.88,
                pointerEvents: 'none',
              }}
            />
          )}

          {/* 5. Smart Center Alignment Snap Hairlines during Drag */}
          {snapGuides.x50 && (
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: 0,
                bottom: 0,
                width: '1px',
                background: '#2BB8E6',
                pointerEvents: 'none',
              }}
            />
          )}
          {snapGuides.y50 && (
            <div
              style={{
                position: 'absolute',
                top: '50%',
                left: 0,
                right: 0,
                height: '1px',
                background: '#2BB8E6',
                pointerEvents: 'none',
              }}
            />
          )}

          {/* 6. Free-Tier Platform M2 Corner Watermark (Unobstructed; hidden when tier === 'pro') */}
          {doc.watermark.enabled && doc.watermark.tier === 'free' && (
            <img
              src={m2WatermarkSrc}
              alt="M2 Watermark"
              style={{
                position: 'absolute',
                ...watermarkPosStyle,
                height: `${Math.max(13, Math.round(stageSize.h * 0.026))}px`,
                width: 'auto',
                opacity: doc.watermark.opacity,
                pointerEvents: 'none',
              }}
            />
          )}

          {/* 7. Safe-Zone & Rule-of-Thirds Overlays */}
          {safeZoneOverlay === 'reels' && (
            <div
              style={{
                position: 'absolute',
                inset: '11% 7% 18% 7%',
                border: '1px dashed rgba(43, 184, 230, 0.8)',
                borderRadius: '8px',
                pointerEvents: 'none',
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  top: '4px',
                  left: '6px',
                  fontSize: '9.5px',
                  fontFamily: 'var(--m2m-font-mono)',
                  color: '#2BB8E6',
                }}
              >
                SAFE ZONE
              </span>
            </div>
          )}

          {safeZoneOverlay === 'grid' && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                backgroundImage:
                  'linear-gradient(to right, rgba(43,184,230,0.4) 1px, transparent 1px), linear-gradient(to bottom, rgba(43,184,230,0.4) 1px, transparent 1px)',
                backgroundSize: '33.333% 33.333%',
                pointerEvents: 'none',
              }}
            />
          )}
        </div>
      </div>

      {/* Dedicated Non-Overlapping Bottom Transport Bar (Never covers bottom of stage!) */}
      <div
        style={{
          height: compact ? '42px' : '48px',
          padding: '0 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '10px',
          flexShrink: 0,
        }}
      >
        <div className="m2m-glass-hud">
          <button
            type="button"
            className="m2m-btn m2m-btn-primary"
            style={{ height: '26px', padding: '0 11px', borderRadius: 'var(--m2m-radius-pill)', fontSize: '12px' }}
            onClick={togglePlaying}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <Pause size={13} /> : <Play size={13} />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ height: '26px', padding: '0 7px' }}
            onClick={() => seekTo(0)}
            title="Restart from 0.0s"
          >
            <RotateCcw size={13} />
          </button>

          <span className="m2m-mono" style={{ fontSize: '11.5px', color: 'var(--m2m-text-primary)', minWidth: '84px' }}>
            {currentTimeSec.toFixed(1)}s / {totalDuration.toFixed(1)}s
          </span>

          {!compact && (
            <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>
              Beat {beatIndex + 1}/{doc.beats.length}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
