import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Grid, Layers, Maximize2, Pause, Play, RotateCcw } from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import { resolvePixelDimensions, type BeatNode, type MotionDoc } from '../types/motionDoc';

interface StageViewportProps {
  compact?: boolean;
}

function parseHeadlineMarkup(headline: string, accentColor: string): React.ReactNode[] {
  const lines = headline.split('/').map((s) => s.trim());
  const out: React.ReactNode[] = [];

  lines.forEach((line, lineIdx) => {
    const tokens = line.split(/(\*[^*]+\*|~[^~]+~)/g).filter(Boolean);
    tokens.forEach((tok, tokIdx) => {
      if (tok.startsWith('*') && tok.endsWith('*')) {
        out.push(
          <span key={`${lineIdx}-${tokIdx}`} style={{ color: accentColor, fontWeight: 700 }}>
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
              textUnderlineOffset: '0.18em',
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

function resolveStageGroundStyle(doc: MotionDoc): {
  bg: string;
  fg: string;
  muted: string;
  cardBg: string;
  cardBorder: string;
  isDarkStage: boolean;
  gridOverlay?: string;
} {
  const { stageMood, preset } = doc.background;
  const { brandKit } = doc;
  const isDarkStage = stageMood === 'obsidianInk' || stageMood === 'mineralSlate';

  let bg = brandKit.paperWarm;
  if (stageMood === 'alabasterGrid') bg = '#F4F6FA';
  if (stageMood === 'editorialIvory') bg = '#FAF7F0';
  if (stageMood === 'studioCyclorama') bg = '#ECEFF5';
  if (stageMood === 'brandWash') bg = `linear-gradient(155deg, ${brandKit.paperWarm} 0%, ${brandKit.accent}18 100%)`;
  if (stageMood === 'obsidianInk') bg = `radial-gradient(circle at 25% 18%, ${brandKit.accent}2B 0%, ${brandKit.stageDark} 68%)`;
  if (stageMood === 'mineralSlate') bg = 'linear-gradient(160deg, #131722 0%, #0B0D14 100%)';

  const fg = isDarkStage ? brandKit.inkLight : brandKit.inkDark;
  const muted = isDarkStage ? 'rgba(245,246,248,0.68)' : 'rgba(6,7,12,0.62)';
  const cardBg = isDarkStage ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.88)';
  const cardBorder = isDarkStage ? 'rgba(255,255,255,0.14)' : 'rgba(6,7,12,0.10)';

  let gridOverlay: string | undefined;
  if (preset === 'swissHairlineGrid' || preset === 'crosshairLedger' || preset === 'isometricBlueprint') {
    const lineCol = isDarkStage ? 'rgba(255,255,255,0.06)' : 'rgba(6,7,12,0.055)';
    gridOverlay = `linear-gradient(to right, ${lineCol} 1px, transparent 1px), linear-gradient(to bottom, ${lineCol} 1px, transparent 1px)`;
  } else if (preset === 'dotMatrixMargin' || preset === 'dotTerrainWave') {
    const dotCol = isDarkStage ? 'rgba(255,255,255,0.14)' : 'rgba(6,7,12,0.14)';
    gridOverlay = `radial-gradient(${dotCol} 1.25px, transparent 1.25px)`;
  }

  return { bg, fg, muted, cardBg, cardBorder, isDarkStage, gridOverlay };
}

function resolveFontFamily(archetype: MotionDoc['typography']['archetype']): string {
  switch (archetype) {
    case 'editorialAuthority':
      return 'Georgia, "Times New Roman", serif';
    case 'systemsMono':
      return 'var(--m2m-font-mono)';
    default:
      return 'var(--m2m-font-sans)';
  }
}

function StageCardPreview({
  beat,
  doc,
  localProgress,
  isDarkStage,
  cardBg,
  cardBorder,
  fg,
  muted,
}: {
  beat: BeatNode;
  doc: MotionDoc;
  localProgress: number;
  isDarkStage: boolean;
  cardBg: string;
  cardBorder: string;
  fg: string;
  muted: string;
}) {
  if (beat.cardWidget === 'none') return null;
  const accent = doc.brandKit.accent;
  const secondary = doc.brandKit.secondary;
  const pct = Math.min(1, Math.max(0.15, localProgress * 1.25));

  return (
    <div
      style={{
        background: cardBg,
        border: `1px solid ${cardBorder}`,
        borderRadius: '18px',
        padding: '5%',
        width: '100%',
        boxShadow: isDarkStage ? '0 22px 44px rgba(0,0,0,0.45)' : '0 18px 36px rgba(10,14,29,0.08)',
        backdropFilter: 'blur(10px)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '10px',
          fontSize: '0.72em',
          fontFamily: 'var(--m2m-font-mono)',
          color: muted,
        }}
      >
        <span>{beat.cardWidget}</span>
        <span style={{ color: accent, fontWeight: 600 }}>{Math.round(pct * 100)}%</span>
      </div>

      {beat.metricValue ? (
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', margin: '6px 0' }}>
          <span style={{ fontSize: '2.1em', fontWeight: 800, color: accent, letterSpacing: '-0.03em' }}>
            {beat.metricValue}
          </span>
          {beat.metricLabel && <span style={{ fontSize: '0.85em', color: muted }}>{beat.metricLabel}</span>}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {[0.88, 0.64, 0.94].map((w, idx) => (
            <div
              key={idx}
              style={{
                height: '8px',
                borderRadius: '999px',
                background: isDarkStage ? 'rgba(255,255,255,0.08)' : 'rgba(6,7,12,0.07)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${Math.round(w * pct * 100)}%`,
                  height: '100%',
                  borderRadius: '999px',
                  background: idx === 1 ? secondary : accent,
                  transition: 'width 90ms linear',
                }}
              />
            </div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7em', color: fg, opacity: 0.78 }}>
            <span>Keyframe Hold</span>
            <span>Spring Overshoot · {doc.format.fps}fps</span>
          </div>
        </div>
      )}
    </div>
  );
}

export const StageViewport: React.FC<StageViewportProps> = ({ compact = false }) => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const currentTimeSec = useStudioStore((s) => s.currentTimeSec);
  const safeZoneOverlay = useStudioStore((s) => s.safeZoneOverlay);
  const togglePlaying = useStudioStore((s) => s.togglePlaying);
  const seekTo = useStudioStore((s) => s.seekTo);
  const stepPlayback = useStudioStore((s) => s.stepPlayback);
  const setSafeZoneOverlay = useStudioStore((s) => s.setSafeZoneOverlay);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 360, h: 640 });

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

  // Fit fixed-aspect canvas inside cinema mat
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const computeFit = () => {
      const rect = el.getBoundingClientRect();
      const pad = compact ? 20 : 48;
      const availW = Math.max(160, rect.width - pad);
      const availH = Math.max(160, rect.height - (compact ? 56 : 76));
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

  const totalDuration = doc.beats.reduce((acc, b) => acc + b.durationSec, 0);

  // Determine active beat + local progress [0..1]
  let beatStart = 0;
  let currentBeat: BeatNode = doc.beats[0];
  let beatIndex = 0;
  for (let i = 0; i < doc.beats.length; i++) {
    const b = doc.beats[i];
    if (isPlaying) {
      if (currentTimeSec >= beatStart && currentTimeSec < beatStart + b.durationSec) {
        currentBeat = b;
        beatIndex = i;
        break;
      }
    } else if (b.id === selectedBeatId) {
      currentBeat = b;
      beatIndex = i;
      break;
    }
    beatStart += b.durationSec;
  }

  const localSec = isPlaying ? Math.max(0, currentTimeSec - beatStart) : currentBeat.durationSec * 0.55;
  const localProgress = Math.min(1, localSec / Math.max(0.1, currentBeat.durationSec));
  const ground = resolveStageGroundStyle(doc);
  const isWide = dims.width >= dims.height * 1.15;
  const effectiveSplit =
    currentBeat.layout === 'split' || (currentBeat.layout === 'autoReflow' && isWide && currentBeat.cardWidget !== 'none');

  // Subtle camera drift interpolation when playing
  const driftFactor = isPlaying ? Math.sin(localProgress * Math.PI) * 0.25 + 0.75 : 1;
  const pitch = currentBeat.camera.pitchX * driftFactor;
  const yaw = currentBeat.camera.yawY * driftFactor;
  const roll = currentBeat.camera.rollZ * driftFactor;
  const zoom = currentBeat.camera.zoom;

  const baseFontPx = Math.max(12, Math.min(stageSize.w, stageSize.h) * 0.045);
  const logoSrc = ground.isDarkStage ? doc.brandKit.logos.white : doc.brandKit.logos.gradient;

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        background: 'var(--m2m-cinema-mat)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        userSelect: 'none',
      }}
    >
      {/* Top Stage Pill Telemetry */}
      <div
        style={{
          position: 'absolute',
          top: compact ? '8px' : '12px',
          left: compact ? '10px' : '16px',
          right: compact ? '10px' : '16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          pointerEvents: 'none',
          zIndex: 5,
        }}
      >
        <div style={{ display: 'flex', gap: '6px', pointerEvents: 'auto' }}>
          <span className="m2m-badge m2m-mono" style={{ background: 'var(--m2m-liquid-glass)', backdropFilter: 'blur(12px)' }}>
            {doc.format.aspectRatio} · {dims.width}×{dims.height} · {doc.format.fps}fps
          </span>
          {!compact && (
            <span className="m2m-badge" style={{ background: 'var(--m2m-liquid-glass)', backdropFilter: 'blur(12px)' }}>
              <Layers size={12} /> {doc.renderMode}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: '6px', pointerEvents: 'auto' }}>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{
              padding: '4px 8px',
              fontSize: '11px',
              background: safeZoneOverlay !== 'none' ? 'var(--m2m-accent-soft)' : 'var(--m2m-liquid-glass)',
              backdropFilter: 'blur(12px)',
            }}
            onClick={() =>
              setSafeZoneOverlay(safeZoneOverlay === 'none' ? 'reels' : safeZoneOverlay === 'reels' ? 'grid' : 'none')
            }
            title="Cycle Safe-Zone Overlays (None / Reels 9:16 / Rule of Thirds)"
          >
            {safeZoneOverlay === 'grid' ? <Grid size={13} /> : <Eye size={13} />}
            <span>{safeZoneOverlay === 'none' ? 'Safe Zones' : safeZoneOverlay === 'reels' ? 'Reels Safe' : 'Thirds'}</span>
          </button>
        </div>
      </div>

      {/* Aspect-Accurate Live Stage Frame */}
      <div
        style={{
          position: 'relative',
          width: `${stageSize.w}px`,
          height: `${stageSize.h}px`,
          background: ground.bg,
          color: ground.fg,
          borderRadius: compact ? '12px' : '16px',
          boxShadow: '0 28px 70px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.1)',
          overflow: 'hidden',
          perspective: '1100px',
          fontSize: `${baseFontPx}px`,
          fontFamily: resolveFontFamily(doc.typography.archetype),
        }}
      >
        {/* Architectural Grid / Material Pattern Layer */}
        {ground.gridOverlay && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              backgroundImage: ground.gridOverlay,
              backgroundSize: `${Math.max(18, Math.round(stageSize.w * 0.06))}px ${Math.max(
                18,
                Math.round(stageSize.w * 0.06)
              )}px`,
              maskImage: doc.background.textZoneClearMask
                ? 'radial-gradient(circle at 50% 46%, rgba(0,0,0,0.22) 15%, rgba(0,0,0,0.95) 75%)'
                : undefined,
              WebkitMaskImage: doc.background.textZoneClearMask
                ? 'radial-gradient(circle at 50% 46%, rgba(0,0,0,0.22) 15%, rgba(0,0,0,0.95) 75%)'
                : undefined,
              pointerEvents: 'none',
            }}
          />
        )}

        {/* 6-DoF Rigged Foreground Camera Plane */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            padding: isWide ? '7% 8%' : '10% 8%',
            display: 'flex',
            flexDirection: effectiveSplit ? 'row' : 'column',
            alignItems: currentBeat.role === 'cta' ? 'center' : effectiveSplit ? 'center' : 'flex-start',
            justifyContent: currentBeat.role === 'cta' ? 'center' : 'center',
            gap: effectiveSplit ? '6%' : '5%',
            textAlign: currentBeat.role === 'cta' ? 'center' : 'left',
            transform: `scale(${zoom}) rotateX(${pitch}deg) rotateY(${yaw}deg) rotateZ(${roll}deg)`,
            transformStyle: 'preserve-3d',
            transition: isPlaying ? 'transform 80ms linear' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {/* End-Card M2 Monogram Mark */}
          {currentBeat.role === 'cta' && (
            <img
              src={logoSrc}
              alt={doc.brandKit.name}
              style={{
                height: `${Math.max(34, Math.round(stageSize.h * 0.09))}px`,
                width: 'auto',
                objectFit: 'contain',
                marginBottom: '6px',
              }}
            />
          )}

          <div
            style={{
              flex: effectiveSplit ? '1 1 52%' : '0 0 auto',
              width: effectiveSplit ? '52%' : '100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: currentBeat.role === 'cta' ? 'center' : 'flex-start',
              gap: '0.65em',
            }}
          >
            {currentBeat.calloutPill && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '0.28em 0.72em',
                  borderRadius: '999px',
                  fontSize: '0.66em',
                  fontFamily: 'var(--m2m-font-mono)',
                  fontWeight: 600,
                  letterSpacing: '0.06em',
                  background:
                    currentBeat.layout === 'warning'
                      ? `${doc.brandKit.warningAmber}22`
                      : `${doc.brandKit.accent}1E`,
                  color: currentBeat.layout === 'warning' ? doc.brandKit.warningAmber : doc.brandKit.accent,
                  border: `1px solid ${
                    currentBeat.layout === 'warning' ? doc.brandKit.warningAmber : doc.brandKit.accent
                  }44`,
                }}
              >
                {currentBeat.calloutPill}
              </span>
            )}

            <h2
              style={{
                margin: 0,
                fontSize: currentBeat.isHero ? '1.68em' : '1.45em',
                lineHeight: 1.14,
                fontWeight: 700,
                letterSpacing: '-0.025em',
                textShadow: doc.typography.enableText3DHero && currentBeat.isHero
                  ? `0 2px 0 ${doc.brandKit.accent}66, 0 8px 20px rgba(0,0,0,0.28)`
                  : undefined,
              }}
            >
              {parseHeadlineMarkup(currentBeat.headline, doc.brandKit.accent)}
            </h2>
          </div>

          {currentBeat.cardWidget !== 'none' && (
            <div style={{ flex: effectiveSplit ? '1 1 44%' : '0 0 auto', width: effectiveSplit ? '44%' : '100%' }}>
              <StageCardPreview
                beat={currentBeat}
                doc={doc}
                localProgress={localProgress}
                isDarkStage={ground.isDarkStage}
                cardBg={ground.cardBg}
                cardBorder={ground.cardBorder}
                fg={ground.fg}
                muted={ground.muted}
              />
            </div>
          )}
        </div>

        {/* Subtle Corner M2 Watermark on non-CTA beats */}
        {currentBeat.role !== 'cta' && (
          <img
            src={logoSrc}
            alt=""
            style={{
              position: 'absolute',
              bottom: '3.5%',
              right: '4.5%',
              height: `${Math.max(14, Math.round(stageSize.h * 0.028))}px`,
              width: 'auto',
              opacity: 0.72,
              pointerEvents: 'none',
            }}
          />
        )}

        {/* Safe-Zone Guides */}
        {safeZoneOverlay === 'reels' && (
          <div
            style={{
              position: 'absolute',
              inset: '11% 7% 18% 7%',
              border: '1px dashed rgba(43, 184, 230, 0.75)',
              borderRadius: '8px',
              pointerEvents: 'none',
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: '4px',
                left: '6px',
                fontSize: '10px',
                fontFamily: 'var(--m2m-font-mono)',
                color: '#2BB8E6',
              }}
            >
              9:16 CAPTION & UI SAFE ZONE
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

      {/* Floating Liquid-Glass Transport HUD */}
      <div
        style={{
          position: 'absolute',
          bottom: compact ? '8px' : '14px',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: compact ? '5px 12px' : '7px 14px',
          borderRadius: 'var(--m2m-radius-pill)',
          background: 'var(--m2m-liquid-glass)',
          backdropFilter: 'blur(16px)',
          border: '1px solid var(--m2m-border-strong)',
          boxShadow: 'var(--m2m-shadow-floating)',
          zIndex: 5,
        }}
      >
        <button
          type="button"
          className="m2m-btn m2m-btn-primary"
          style={{ padding: '5px 10px', borderRadius: 'var(--m2m-radius-pill)' }}
          onClick={togglePlaying}
          aria-label={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? <Pause size={14} /> : <Play size={14} />}
          <span style={{ fontSize: '12px' }}>{isPlaying ? 'Pause' : 'Play'}</span>
        </button>

        <button
          type="button"
          className="m2m-btn m2m-btn-ghost"
          style={{ padding: '5px 8px' }}
          onClick={() => seekTo(0)}
          title="Restart from 0.0s"
        >
          <RotateCcw size={13} />
        </button>

        <span className="m2m-mono" style={{ fontSize: '12px', color: 'var(--m2m-text-primary)', minWidth: '88px' }}>
          {currentTimeSec.toFixed(1)}s / {totalDuration.toFixed(1)}s
        </span>

        {!compact && (
          <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>
            Beat {beatIndex + 1}/{doc.beats.length} · <Maximize2 size={11} style={{ verticalAlign: 'middle' }} />{' '}
            {currentBeat.camera.preset}
          </span>
        )}
      </div>
    </div>
  );
};
