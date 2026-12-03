import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { computeEffectivePlaybackDurationSec } from '../audio/eventsBus';
import { useLiveStudioAudioSync } from '../audio/liveStudioAudioPlayer';
import {
  aspectRatioValue,
  normalizeMotionDoc,
  resolvePixelDimensions,
  type MotionDoc,
} from '../types/motionDoc';
import { posterizeTime } from './physics';
import { evaluateMotionLayer } from './motionEvaluator';
import { evaluateCameraMove, focalToPerspectivePx } from './cameraEvaluator';
import { StageBackgroundRenderer } from './StageBackgroundRenderer';
import { resolveAccessibleStagePalette, resolveBeatEffectiveDoc } from './stageContrast';
import { computeLayerEntranceTransform, StageLayerVisual } from './StageViewport';
import { ThreeVolumetricStage } from './three/ThreeVolumetricStage';
import { computeBeatTransitionStyle } from './transitions';

interface LiveStageShowcasePlayerProps {
  doc: MotionDoc;
  enableWebGl3D?: boolean;
  autoPlay?: boolean;
  maxStageHeightPx?: number;
  onOpenInStudio?: () => void;
}

const isJsdomEnv =
  typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent ?? '');

/**
 * Standalone, zero-store-mutation Live M2M Stage Player for the `/` Landing Page Hero.
 * Executes the real M2M Studio rendering pipeline (Procedural/Shader/Material Grounds,
 * single-context Three.js Volumetric 3D, damped spring physics, kinetic typography,
 * camera perspective drift, and optional live 48kHz SND.dev + CC0 master audio).
 */
export const LiveStageShowcasePlayer: React.FC<LiveStageShowcasePlayerProps> = ({
  doc: rawDoc,
  enableWebGl3D = true,
  autoPlay = true,
  maxStageHeightPx = 430,
  onOpenInStudio,
}) => {
  const doc = useMemo(() => normalizeMotionDoc(rawDoc), [rawDoc]);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [hostWidth, setHostWidth] = useState(560);
  const [isPlaying, setIsPlaying] = useState(autoPlay);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0.35);

  const totalDurationSec = useMemo(
    () => Math.max(0.5, computeEffectivePlaybackDurationSec(doc)),
    [doc]
  );

  // Reset playhead cleanly whenever user switches showcase template
  useEffect(() => {
    setCurrentTimeSec(0.2);
    setIsPlaying(autoPlay);
  }, [doc.templateId, doc.title, autoPlay]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 140) {
        setHostWidth(w);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!isPlaying || isJsdomEnv) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.08, Math.max(0, (now - last) / 1000));
      last = now;
      setCurrentTimeSec((prev) => {
        const next = prev + dt;
        return next >= totalDurationSec ? 0 : next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, totalDurationSec]);

  // Lazy-loads 48kHz foley + soundtrack ONLY when visitor explicitly toggles sound ON
  useLiveStudioAudioSync(soundEnabled ? doc : undefined, isPlaying && soundEnabled, currentTimeSec);

  const evalTimeSec =
    doc.format.posterizeFps > 0
      ? posterizeTime(currentTimeSec, doc.format.posterizeFps)
      : currentTimeSec;

  const beatStarts = useMemo(() => {
    const starts: number[] = [];
    let acc = 0;
    for (const b of doc.beats) {
      starts.push(acc);
      acc += b.durationSec;
    }
    return starts;
  }, [doc.beats]);

  let beatIndex = 0;
  for (let i = 0; i < doc.beats.length; i++) {
    const start = beatStarts[i];
    const dur = doc.beats[i].durationSec;
    if (evalTimeSec >= start && evalTimeSec < start + dur) {
      beatIndex = i;
      break;
    }
    if (i === doc.beats.length - 1 && evalTimeSec >= start) {
      beatIndex = i;
    }
  }

  const currentBeat = doc.beats[beatIndex] ?? doc.beats[0];
  const localSec = Math.max(0, evalTimeSec - (beatStarts[beatIndex] ?? 0));
  const localProgress = Math.min(1, localSec / Math.max(0.1, currentBeat.durationSec));
  const effectiveBeatDoc = resolveBeatEffectiveDoc(doc, currentBeat);
  const palette = resolveAccessibleStagePalette(doc, currentBeat);

  const dims = resolvePixelDimensions(doc.format.aspectRatio, doc.format.resolutionTier);
  const aspect = dims.width / dims.height;

  const availW = Math.max(220, hostWidth - 28);
  const availH = maxStageHeightPx;
  let frameW = availW;
  let frameH = frameW / aspect;
  if (frameH > availH) {
    frameH = availH;
    frameW = frameH * aspect;
  }

  const virtualMinor = 540;
  const virtualW = aspect >= 1 ? Math.round(virtualMinor * aspect) : virtualMinor;
  const virtualH = aspect >= 1 ? virtualMinor : Math.round(virtualMinor / aspect);
  const scaleFactor = frameW / virtualW;
  const mu = virtualMinor / 100;

  const hasVolumetric3D =
    enableWebGl3D &&
    !isJsdomEnv &&
    (effectiveBeatDoc.background.family === 'threeWorld' ||
      currentBeat.layers.some((l) => l.kind === 'model3d'));

  const prevBeat = beatIndex > 0 ? doc.beats[beatIndex - 1] : null;
  const transitionFrame = computeBeatTransitionStyle(
    prevBeat ? prevBeat.transitionOut : null,
    beatIndex < doc.beats.length - 1 ? currentBeat.transitionOut : null,
    localSec,
    currentBeat.durationSec
  );

  const driftProgress = localProgress - 0.5;
  const camPitch = currentBeat.camera.pitchX + driftProgress * 1.4;
  const camYaw = currentBeat.camera.yawY + driftProgress * 2.2;
  const camRoll = currentBeat.camera.rollZ;
  const camZoom = currentBeat.camera.zoom + localProgress * 0.018;
  const camMoveFrame = evaluateCameraMove(currentBeat, localSec);

  const jumpToBeat = (idx: number) => {
    const targetStart = beatStarts[idx] ?? 0;
    setCurrentTimeSec(targetStart + 0.04);
  };

  return (
    <div
      ref={hostRef}
      data-testid="live-stage-showcase-player"
      style={{
        width: '100%',
        borderRadius: 'var(--m2m-radius-lg)',
        background: 'var(--m2m-cinema-mat)',
        border: '1px solid var(--m2m-border-default)',
        boxShadow: 'var(--m2m-stage-frame-shadow)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Top Cinema Frame Telemetry Strip */}
      <div
        style={{
          padding: '10px 14px',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          background: 'var(--m2m-fg)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <span
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '999px',
              background: isPlaying ? 'var(--m2m-success-border)' : 'var(--m2m-text-tertiary)',
              flexShrink: 0,
            }}
          />
          <span
            style={{
              fontSize: '12.5px',
              fontWeight: 700,
              color: 'var(--m2m-text-primary)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {doc.title}
          </span>
          <span className="m2m-badge m2m-mono" style={{ fontSize: '10.5px' }}>
            {doc.format.aspectRatio} · {doc.format.posterizeFps > 0 ? `${doc.format.posterizeFps}fps Clay` : `${doc.format.fps}fps`}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            aria-label={soundEnabled ? 'Mute live stage sound' : 'Enable live stage sound'}
            onClick={() => setSoundEnabled((v) => !v)}
            style={{
              height: '28px',
              padding: '0 10px',
              fontSize: '11.5px',
              border: soundEnabled
                ? '1px solid var(--m2m-border-accent)'
                : '1px solid var(--m2m-border-subtle)',
              background: soundEnabled ? 'var(--m2m-brand-subtle)' : 'transparent',
              color: soundEnabled ? 'var(--m2m-text-brand)' : 'var(--m2m-text-secondary)',
            }}
          >
            {soundEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
            <span>{soundEnabled ? 'Sound Live' : 'Sound Off'}</span>
          </button>

          {onOpenInStudio && (
            <button
              type="button"
              className="m2m-btn m2m-btn-brand"
              onClick={onOpenInStudio}
              style={{ height: '28px', padding: '0 11px', fontSize: '11.5px' }}
            >
              Edit in Studio
            </button>
          )}
        </div>
      </div>

      {/* Live Cinema Mat Viewport */}
      <div
        style={{
          minHeight: `${Math.round(Math.max(260, frameH + 28))}px`,
          padding: '14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
          background: `radial-gradient(circle at 50% 44%, ${palette.fgAccent}22 0%, transparent 72%)`,
        }}
      >
        <div
          onClick={() => setIsPlaying((p) => !p)}
          title={isPlaying ? 'Click stage to pause' : 'Click stage to resume'}
          style={{
            position: 'relative',
            width: `${Math.round(frameW)}px`,
            height: `${Math.round(frameH)}px`,
            borderRadius: '12px',
            overflow: 'hidden',
            cursor: 'pointer',
            boxShadow: 'var(--m2m-shadow-high)',
            border: `1px solid ${palette.fgSecondary}2E`,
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
            <StageBackgroundRenderer
              doc={effectiveBeatDoc}
              palette={palette}
              timeSec={evalTimeSec}
              beatIndex={beatIndex}
              width={virtualW}
              height={virtualH}
            />

            {hasVolumetric3D && (
              <ThreeVolumetricStage
                doc={effectiveBeatDoc}
                beat={currentBeat}
                palette={palette}
                timeSec={evalTimeSec}
                localSec={localSec}
                localProgress={localProgress}
                isPlaying={isPlaying}
                camPitchDeg={camPitch}
                camYawDeg={camYaw}
                camRollDeg={camRoll}
                camZoom={camZoom}
                width={virtualW}
                height={virtualH}
              />
            )}

            {/* 2.5D Camera Perspective & Foreground Kinetic Scene Graph */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                perspective: '1100px',
                transformStyle: 'preserve-3d',
                ...transitionFrame.containerStyle,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  transformStyle: 'preserve-3d',
                  transform: `perspective(${focalToPerspectivePx(currentBeat.camera.focalLengthMm * camMoveFrame.focalMul, 900)}px) translate(${camMoveFrame.txPct.toFixed(2)}%, ${camMoveFrame.tyPct.toFixed(2)}%) scale(${(camZoom * camMoveFrame.scaleMul).toFixed(3)}) rotateX(${(camPitch * 0.28).toFixed(2)}deg) rotateY(${(camYaw * 0.28 + camMoveFrame.rotYAddDeg).toFixed(2)}deg) rotateZ(${camRoll.toFixed(2)}deg)`,
                }}
              >
                {currentBeat.layers
                  .filter((l) => l.kind !== 'model3d' || !hasVolumetric3D)
                  .map((layer) => {
                    const motionLayer = evaluateMotionLayer(layer, localSec, currentBeat.layers, new Set(), aspectRatioValue(doc.format.aspectRatio));
                    const ent = computeLayerEntranceTransform(
                      motionLayer,
                      localSec,
                      isPlaying,
                      currentBeat.durationSec
                    );
                    const mt = layer.motionTarget;
                    const driftX = mt ? mt.dxPct * localProgress : 0;
                    const driftY = mt ? mt.dyPct * localProgress : 0;
                    const driftScale = mt ? 1 + mt.dScale * localProgress : 1;
                    const driftRot = mt ? mt.dRotDeg * localProgress : 0;

                    return (
                      <div
                        key={layer.id}
                        style={{
                          position: 'absolute',
                          left: `${motionLayer.x + driftX}%`,
                          top: `${motionLayer.y + driftY}%`,
                          width: `${motionLayer.widthPct}%`,
                          opacity: ent.opacity,
                          filter: ent.blurPx > 0.15 ? `blur(${ent.blurPx.toFixed(1)}px)` : undefined,
                          clipPath:
                            ent.clipInsetPct > 0.2
                              ? `inset(0 0 ${ent.clipInsetPct.toFixed(1)}% 0)`
                              : undefined,
                          transform: `translate(-50%, -50%) translate3d(${ent.dxPx.toFixed(1)}px, ${ent.dyPx.toFixed(1)}px, ${layer.z}px) scale(${(motionLayer.scale * ent.scaleMul * driftScale).toFixed(3)}) rotate(${(motionLayer.rotationDeg + ent.rotAddDeg + driftRot).toFixed(2)}deg)`,
                          pointerEvents: 'none',
                        }}
                      >
                        <StageLayerVisual
                          layer={motionLayer}
                          doc={effectiveBeatDoc}
                          palette={palette}
                          mu={mu}
                          localTimeSec={localSec}
                          localProgress={localProgress}
                          isPlaying={isPlaying}
                          isEditing={false}
                        />
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Beat Timeline Scrubber Dock */}
      <div
        style={{
          padding: '10px 14px',
          background: 'var(--m2m-fg)',
          borderTop: '1px solid var(--m2m-border-subtle)',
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
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              className="m2m-btn"
              aria-label={isPlaying ? 'Pause showcase film' : 'Play showcase film'}
              onClick={() => setIsPlaying((p) => !p)}
              style={{ height: '28px', padding: '0 10px', fontSize: '11.5px' }}
            >
              {isPlaying ? <Pause size={12} /> : <Play size={12} />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              aria-label="Restart showcase film"
              onClick={() => {
                setCurrentTimeSec(0);
                setIsPlaying(true);
              }}
              style={{ height: '28px', padding: '0 8px', fontSize: '11.5px' }}
              title="Restart from Beat 1"
            >
              <RotateCcw size={12} />
            </button>
          </div>

          <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-secondary)' }}>
            Beat {beatIndex + 1}/{doc.beats.length} ({currentBeat.role}) · {currentTimeSec.toFixed(1)}s /{' '}
            {totalDurationSec.toFixed(1)}s
          </span>
        </div>

        {/* Segmented Beat Progress Rail */}
        <div
          role="tablist"
          aria-label="Scrub showcase beats"
          style={{
            display: 'grid',
            gridTemplateColumns: doc.beats.map((b) => `${Math.max(1, b.durationSec)}fr`).join(' '),
            gap: '4px',
          }}
        >
          {doc.beats.map((beat, idx) => {
            const isActive = idx === beatIndex;
            const isPast = idx < beatIndex;
            const fillPct = isPast ? 100 : isActive ? Math.round(localProgress * 100) : 0;
            return (
              <button
                key={beat.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={`Jump to Beat ${idx + 1}: ${beat.role}`}
                onClick={() => jumpToBeat(idx)}
                title={`Beat ${idx + 1} · ${beat.role} (${beat.durationSec.toFixed(1)}s)`}
                style={{
                  height: '7px',
                  padding: 0,
                  borderRadius: '999px',
                  border: 'none',
                  background: 'var(--m2m-sunk)',
                  overflow: 'hidden',
                  cursor: 'pointer',
                  position: 'relative',
                }}
              >
                <div
                  style={{
                    width: `${fillPct}%`,
                    height: '100%',
                    borderRadius: '999px',
                    background: 'var(--m2m-brand)',
                    transition: isActive ? 'none' : 'width 160ms ease',
                  }}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
