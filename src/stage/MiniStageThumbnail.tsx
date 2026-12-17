import React, { useEffect, useRef, useState } from 'react';
import { aspectRatioValue, normalizeMotionDoc, resolvePixelDimensions, type MotionDoc } from '../types/motionDoc';
import { StageBackgroundRenderer } from './StageBackgroundRenderer';
import { resolveAccessibleStagePalette, resolveBeatEffectiveDoc } from './stageContrast';
import { StageLayerVisual } from './StageViewport';
import { evaluateMotionLayer } from './motionEvaluator';

interface MiniStageThumbnailProps {
  doc: MotionDoc;
  heightPx?: number;
}

/**
 * Aspect-true showcase preview for /projects cards:
 *  - Landscape (`16:9`, `4:3`, `5:4`): fills 100% of card width edge-to-edge (zero black letterbox bars!)
 *  - Portrait & Square (`9:16`, `4:5`, `1:1`): generous 252px studio showcase frame over a soft,
 *    color-matched ambient backdrop so 9:16 vertical compositions read clearly at a glance!
 */
export const MiniStageThumbnail: React.FC<MiniStageThumbnailProps> = ({ doc: rawDoc, heightPx = 248 }) => {
  const doc = normalizeMotionDoc(rawDoc);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [boxW, setBoxW] = useState(320);
  const [hoverPlaying, setHoverPlaying] = useState(false);
  const [simTime, setSimTime] = useState(1.1);
  const [hasEnteredView, setHasEnteredView] = useState(
    () => typeof IntersectionObserver === 'undefined'
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || hasEnteredView || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setHasEnteredView(true);
          io.disconnect();
        }
      },
      { rootMargin: '200px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasEnteredView]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 80) setBoxW(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const dims = resolvePixelDimensions(doc.format.aspectRatio, doc.format.resolutionTier);
  const ratio = dims.width / dims.height;
  const isLandscape = ratio >= 1.18;

  // Landscape fills 100% card width; Portrait/Square gets generous 252px vertical stage!
  let containerH = heightPx;
  let frameW: number;
  let frameH: number;

  if (isLandscape) {
    frameW = boxW;
    frameH = Math.round(boxW / ratio);
    containerH = frameH;
  } else {
    containerH = Math.max(heightPx, 248);
    frameH = containerH - 16;
    frameW = frameH * ratio;
    if (frameW > boxW - 16) {
      frameW = boxW - 16;
      frameH = frameW / ratio;
    }
  }

  // Canonical virtual stage (440px minor axis -> crisp legible miniature typography & zero clipping!)
  const virtualMinor = 440;
  const virtualW = ratio >= 1 ? Math.round(virtualMinor * ratio) : virtualMinor;
  const virtualH = ratio >= 1 ? virtualMinor : Math.round(virtualMinor / ratio);
  const scaleFactor = frameW / virtualW;
  const mu = virtualMinor / 100;

  const totalSec = Math.max(1, doc.beats.reduce((acc, b) => acc + b.durationSec, 0));

  useEffect(() => {
    if (!hoverPlaying) {
      setSimTime(1.1);
      return;
    }
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;
      setSimTime((prev) => (prev + dt) % totalSec);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [hoverPlaying, totalSec]);

  let acc = 0;
  let activeBeat = doc.beats[0];
  let beatIdx = 0;
  for (let i = 0; i < doc.beats.length; i++) {
    const b = doc.beats[i];
    if (simTime >= acc && simTime < acc + b.durationSec) {
      activeBeat = b;
      beatIdx = i;
      break;
    }
    acc += b.durationSec;
  }

  const localSec = Math.max(0, simTime - acc);
  const localProgress = Math.min(1, localSec / Math.max(0.1, activeBeat.durationSec));
  const effectiveDoc = resolveBeatEffectiveDoc(doc, activeBeat);
  const palette = resolveAccessibleStagePalette(doc, activeBeat);

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => setHoverPlaying(true)}
      onMouseLeave={() => setHoverPlaying(false)}
      onClick={() => setHoverPlaying((p) => !p)}
      style={{
        width: '100%',
        height: `${Math.round(containerH)}px`,
        borderRadius: 'var(--m2m-radius-md)',
        background: isLandscape
          ? palette.bgBaseHex
          : `radial-gradient(circle at 50% 45%, ${palette.fgAccent}26 0%, ${palette.bgBaseHex}EE 78%)`,
        border: '1px solid var(--m2m-border-subtle)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        overflow: 'hidden',
        cursor: 'pointer',
      }}
      title="Tap or hover to scrub preview"
    >
      {/* Display-sized viewport wrapper */}
      <div
        style={{
          position: 'relative',
          width: `${Math.round(frameW)}px`,
          height: `${Math.round(frameH)}px`,
          borderRadius: isLandscape ? '0px' : '9px',
          overflow: 'hidden',
          boxShadow: isLandscape ? 'none' : '0 10px 28px rgba(0,0,0,0.36)',
          border: isLandscape ? 'none' : `1px solid ${palette.fgSecondary}28`,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: `${virtualW}px`,
            height: `${virtualH}px`,
            transformOrigin: 'top left',
            transform: `scale(${scaleFactor.toFixed(4)})`,
          }}
        >
          {hasEnteredView && (
            <StageBackgroundRenderer
              doc={effectiveDoc}
              palette={palette}
              timeSec={simTime}
              beatIndex={beatIdx}
              width={virtualW}
              height={virtualH}
            />
          )}

          {hasEnteredView && (activeBeat.layers.length === 0 ? (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: `${mu * 3.4}px`,
                fontWeight: 700,
                color: palette.fgSecondary,
                fontFamily: 'var(--m2m-font-mono)',
              }}
            >
              BLANK CANVAS
            </div>
          ) : (
            activeBeat.layers.map((layer) => {
              const motionLayer = evaluateMotionLayer(layer, localSec, activeBeat.layers, new Set(), aspectRatioValue(doc.format.aspectRatio));
              return (
              <div
                key={layer.id}
                style={{
                  position: 'absolute',
                  left: `${motionLayer.x}%`,
                  top: `${motionLayer.y}%`,
                  width: `${motionLayer.widthPct}%`,
                  transform: `translate(-50%, -50%) scale(${motionLayer.scale}) rotate(${motionLayer.rotationDeg}deg)`,
                  opacity: motionLayer.opacity,
                }}
              >
                <StageLayerVisual
                  layer={motionLayer}
                  doc={doc}
                  palette={palette}
                  mu={mu}
                  localTimeSec={localSec}
                  localProgress={localProgress}
                  isPlaying={hoverPlaying}
                  isEditing={false}
                  siblings={activeBeat.layers}
                  beat={activeBeat}
                />
              </div>
              );
            })
          ))}
        </div>
      </div>

      <span
        className="m2m-mono"
        style={{
          position: 'absolute',
          bottom: '7px',
          right: '8px',
          fontSize: 'var(--m2m-font-xs)',
          padding: '2px 7px',
          borderRadius: '999px',
          background: 'var(--m2m-liquid-glass)',
          color: 'var(--m2m-text-secondary)',
        }}
      >
        {hoverPlaying ? `${simTime.toFixed(1)}s` : `${doc.format.aspectRatio} · Preview`}
      </span>
    </div>
  );
};
