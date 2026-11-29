import React, { useEffect, useState } from 'react';
import { normalizeMotionDoc, resolvePixelDimensions, type MotionDoc } from '../types/motionDoc';
import { StageBackgroundRenderer } from './StageBackgroundRenderer';
import { resolveAccessibleStagePalette } from './stageContrast';
import { StageLayerVisual } from './StageViewport';

interface MiniStageThumbnailProps {
  doc: MotionDoc;
  heightPx?: number;
}

/**
 * Aspect-accurate 1:1 optical miniature stage preview for /projects cards.
 * Renders at a canonical 540px minor-axis virtual stage and scales down via CSS transform
 * so browser minimum-font clamps never inflate or overlap text/widgets in thumbnails!
 */
export const MiniStageThumbnail: React.FC<MiniStageThumbnailProps> = ({ doc: rawDoc, heightPx = 162 }) => {
  const doc = normalizeMotionDoc(rawDoc);
  const [hoverPlaying, setHoverPlaying] = useState(false);
  const [simTime, setSimTime] = useState(0.85);

  const dims = resolvePixelDimensions(doc.format.aspectRatio, doc.format.resolutionTier);
  const ratio = dims.width / dims.height;

  const maxW = 272;
  let frameH = heightPx - 20;
  let frameW = frameH * ratio;
  if (frameW > maxW) {
    frameW = maxW;
    frameH = frameW / ratio;
  }

  // Canonical virtual stage (540px minor axis -> mu = 5.4, zero sub-pixel font inflation!)
  const virtualMinor = 540;
  const virtualW = ratio >= 1 ? Math.round(virtualMinor * ratio) : virtualMinor;
  const virtualH = ratio >= 1 ? virtualMinor : Math.round(virtualMinor / ratio);
  const scaleFactor = frameW / virtualW;
  const mu = virtualMinor / 100;

  const totalSec = Math.max(1, doc.beats.reduce((acc, b) => acc + b.durationSec, 0));

  useEffect(() => {
    if (!hoverPlaying) {
      setSimTime(0.85);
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
  const palette = resolveAccessibleStagePalette(doc);

  return (
    <div
      onMouseEnter={() => setHoverPlaying(true)}
      onMouseLeave={() => setHoverPlaying(false)}
      onClick={() => setHoverPlaying((p) => !p)}
      style={{
        width: '100%',
        height: `${heightPx}px`,
        borderRadius: 'var(--m2m-radius-md)',
        background: 'var(--m2m-cinema-mat)',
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
          borderRadius: '7px',
          overflow: 'hidden',
          boxShadow: '0 8px 24px rgba(0,0,0,0.48)',
          pointerEvents: 'none',
        }}
      >
        {/* Canonical 540p virtual stage scaled uniformly */}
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
          <StageBackgroundRenderer
            doc={doc}
            palette={palette}
            timeSec={simTime}
            beatIndex={beatIdx}
            width={virtualW}
            height={virtualH}
          />

          {activeBeat.layers.length === 0 ? (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: `${mu * 3.2}px`,
                color: palette.fgSecondary,
                fontFamily: 'var(--m2m-font-mono)',
              }}
            >
              BLANK CANVAS
            </div>
          ) : (
            activeBeat.layers.map((layer) => (
              <div
                key={layer.id}
                style={{
                  position: 'absolute',
                  left: `${layer.x}%`,
                  top: `${layer.y}%`,
                  width: `${layer.widthPct}%`,
                  transform: `translate(-50%, -50%) scale(${layer.scale}) rotate(${layer.rotationDeg}deg)`,
                  opacity: layer.opacity,
                }}
              >
                <StageLayerVisual
                  layer={layer}
                  doc={doc}
                  palette={palette}
                  mu={mu}
                  localTimeSec={localSec}
                  localProgress={localProgress}
                  isPlaying={hoverPlaying}
                  isEditing={false}
                />
              </div>
            ))
          )}
        </div>
      </div>

      <span
        className="m2m-mono"
        style={{
          position: 'absolute',
          bottom: '6px',
          right: '8px',
          fontSize: '9.5px',
          padding: '1px 6px',
          borderRadius: '999px',
          background: 'var(--m2m-liquid-glass)',
          color: 'var(--m2m-text-secondary)',
        }}
      >
        {hoverPlaying ? `${simTime.toFixed(1)}s` : 'Preview'}
      </span>
    </div>
  );
};
