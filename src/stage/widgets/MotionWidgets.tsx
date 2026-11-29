import React from 'react';
import type { CardWidgetKind } from '../../types/motionDoc';
import { clamp, easeOutQuint, springEval } from '../physics';
import type { AccessibleStagePalette } from '../stageContrast';

interface MotionWidgetProps {
  kind: CardWidgetKind;
  title?: string;
  localProgress: number; // 0..1 across beat
  localTimeSec: number;
  palette: AccessibleStagePalette;
  mu: number;
  puppetWarp?: number;
}

export const MotionWidgetCard: React.FC<MotionWidgetProps> = ({
  kind,
  title,
  localProgress,
  localTimeSec,
  palette,
  mu,
  puppetWarp = 0,
}) => {
  if (kind === 'none') return null;

  const p = clamp(localProgress * 1.35, 0, 1);
  const eased = easeOutQuint(p);
  const spring = clamp(springEval(localTimeSec, { stiffness: 210, damping: 18 }), 0, 1.12);
  const accent = palette.fgAccent;
  const accent2 = palette.fgAccent2;
  const trackBg = palette.isDarkStage ? 'rgba(255,255,255,0.09)' : 'rgba(11,13,20,0.08)';
  const radius = Math.max(10, mu * 2.8);

  const shellStyle: React.CSSProperties = {
    width: '100%',
    background: palette.cardBg,
    border: `1px solid ${palette.cardBorder}`,
    borderRadius: `${radius}px`,
    padding: `${Math.max(10, mu * 3.2)}px`,
    boxShadow: palette.isDarkStage
      ? '0 18px 42px rgba(0,0,0,0.48)'
      : '0 14px 34px rgba(12,16,28,0.09)',
    backdropFilter: 'blur(12px)',
    color: palette.fgPrimary,
    fontSize: `${Math.max(10, mu * 2.5)}px`,
  };

  const renderBody = () => {
    switch (kind) {
      case 'DualRailEasing': {
        const linearX = clamp(localProgress * 1.25, 0, 1) * 88;
        const springX = clamp(spring, 0, 1.04) * 88;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 2.2}px` }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8em', color: palette.fgSecondary, marginBottom: '4px' }}>
                <span>Linear</span>
                <span style={{ fontFamily: 'var(--m2m-font-mono)' }}>constant</span>
              </div>
              <div style={{ position: 'relative', height: `${Math.max(10, mu * 2.2)}px`, background: trackBg, borderRadius: '999px' }}>
                <div
                  style={{
                    position: 'absolute',
                    left: `${linearX}%`,
                    top: '50%',
                    transform: 'translate(-50%, -50%)',
                    width: `${Math.max(12, mu * 2.8)}px`,
                    height: `${Math.max(12, mu * 2.8)}px`,
                    borderRadius: '50%',
                    background: palette.fgSecondary,
                  }}
                />
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8em', color: accent, fontWeight: 700, marginBottom: '4px' }}>
                <span>Spring Physics</span>
                <span style={{ fontFamily: 'var(--m2m-font-mono)' }}>ζ = 0.62</span>
              </div>
              <div style={{ position: 'relative', height: `${Math.max(10, mu * 2.2)}px`, background: trackBg, borderRadius: '999px' }}>
                <div
                  style={{
                    position: 'absolute',
                    left: `${springX}%`,
                    top: '50%',
                    transform: 'translate(-50%, -50%)',
                    width: `${Math.max(14, mu * 3.1)}px`,
                    height: `${Math.max(14, mu * 3.1)}px`,
                    borderRadius: '50%',
                    background: accent,
                    boxShadow: `0 0 14px ${accent}88`,
                  }}
                />
              </div>
            </div>
          </div>
        );
      }

      case 'TimelineKeyframes': {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 1.8}px` }}>
            {[
              { label: 'Camera Orbit', start: 6, w: 58 * eased, col: accent },
              { label: 'Headline Mask', start: 18, w: 66 * eased, col: accent2 },
              { label: 'Foley Transient', start: 34, w: 42 * eased, col: accent },
            ].map((lane) => (
              <div key={lane.label} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ width: '36%', fontSize: '0.78em', color: palette.fgSecondary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {lane.label}
                </span>
                <div style={{ flex: 1, position: 'relative', height: `${Math.max(8, mu * 1.9)}px`, background: trackBg, borderRadius: '6px' }}>
                  <div
                    style={{
                      position: 'absolute',
                      left: `${lane.start}%`,
                      width: `${lane.w}%`,
                      top: 0,
                      bottom: 0,
                      borderRadius: '6px',
                      background: lane.col,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        );
      }

      case 'CodeDiffWindow': {
        const lines = [
          { sign: '-', text: 'await manualDeploy(region);', color: '#F43F5E', bg: 'rgba(244,63,94,0.12)' },
          { sign: '+', text: 'edgeCanary.rollout({ zeroDowntime: true });', color: '#10B981', bg: 'rgba(16,185,129,0.14)' },
          { sign: '+', text: 'verifyP99Latency("< 18ms");', color: '#10B981', bg: 'rgba(16,185,129,0.14)' },
        ];
        return (
          <div style={{ fontFamily: 'var(--m2m-font-mono)', fontSize: '0.78em', display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <div style={{ display: 'flex', gap: '5px', marginBottom: '3px' }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#F43F5E' }} />
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#F59E0B' }} />
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#10B981' }} />
            </div>
            {lines.map((ln, idx) => {
              const show = clamp((localProgress - idx * 0.14) * 3.2, 0, 1);
              return (
                <div
                  key={idx}
                  style={{
                    padding: '4px 7px',
                    borderRadius: '6px',
                    background: ln.bg,
                    color: ln.color,
                    opacity: show,
                    transform: `translateX(${(1 - show) * 10}px)`,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  <strong>{ln.sign}</strong> {ln.text}
                </div>
              );
            })}
          </div>
        );
      }

      case 'SparklineTrend': {
        const pts = [72, 66, 68, 52, 46, 32, 22, 14];
        const pathD = pts
          .map((y, idx) => `${idx === 0 ? 'M' : 'L'} ${(idx / (pts.length - 1)) * 200} ${y}`)
          .join(' ');
        const dashOffset = Math.round((1 - eased) * 260);
        return (
          <div>
            <svg viewBox="0 0 200 84" style={{ width: '100%', height: `${Math.max(46, mu * 12)}px`, overflow: 'visible' }}>
              <path
                d={pathD}
                fill="none"
                stroke={accent}
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray="260"
                strokeDashoffset={dashOffset}
              />
              <circle cx={200 * eased} cy={pts[Math.min(pts.length - 1, Math.floor(eased * (pts.length - 1)))]} r="5.5" fill={accent2} />
            </svg>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78em', color: palette.fgSecondary }}>
              <span>Global Edge P99</span>
              <strong style={{ color: accent, fontFamily: 'var(--m2m-font-mono)' }}>{Math.round(88 - eased * 70)}ms</strong>
            </div>
          </div>
        );
      }

      case 'BarGrowth':
      case 'StaggerBars': {
        const heights = [0.38, 0.56, 0.48, 0.78, 0.96];
        return (
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8%', height: `${Math.max(54, mu * 14)}px`, paddingTop: '8px' }}>
            {heights.map((h, i) => {
              const barP = clamp((localProgress - i * 0.08) * 2.2, 0, 1);
              return (
                <div
                  key={i}
                  style={{
                    flex: 1,
                    height: `${Math.max(12, Math.round(h * easeOutQuint(barP) * 100))}%`,
                    borderRadius: '6px 6px 3px 3px',
                    background: i === heights.length - 1 ? accent : accent2,
                    opacity: i === heights.length - 1 ? 1 : 0.65,
                  }}
                />
              );
            })}
          </div>
        );
      }

      case 'OdometerStat': {
        const val = Math.round(eased * 94);
        return (
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px' }}>
            <span
              style={{
                fontSize: '2.35em',
                fontWeight: 800,
                color: accent,
                fontFamily: 'var(--m2m-font-mono)',
                fontVariantNumeric: 'tabular-nums',
                letterSpacing: '-0.04em',
              }}
            >
              {val}%
            </span>
            <span style={{ fontSize: '0.85em', color: palette.fgSecondary }}>Measured Lift</span>
          </div>
        );
      }

      case 'BeforeAfterWipe': {
        const split = Math.round(25 + eased * 50);
        return (
          <div
            style={{
              position: 'relative',
              height: `${Math.max(52, mu * 13)}px`,
              borderRadius: '10px',
              overflow: 'hidden',
              background: trackBg,
            }}
          >
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                paddingRight: '12px',
                fontSize: '0.82em',
                color: palette.fgSecondary,
              }}
            >
              Before
            </div>
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                bottom: 0,
                width: `${split}%`,
                background: `linear-gradient(135deg, ${accent}38, ${accent2}38)`,
                borderRight: `2px solid ${accent}`,
                display: 'flex',
                alignItems: 'center',
                paddingLeft: '12px',
                fontWeight: 700,
                color: palette.fgPrimary,
                fontSize: '0.85em',
              }}
            >
              After
            </div>
          </div>
        );
      }

      case 'ProcessFlow': {
        const steps = ['Ingest', 'Verify', 'Live'];
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
            {steps.map((st, idx) => {
              const active = localProgress >= idx * 0.25;
              return (
                <React.Fragment key={st}>
                  <div
                    style={{
                      padding: '6px 10px',
                      borderRadius: '999px',
                      background: active ? `${accent}26` : trackBg,
                      border: `1px solid ${active ? accent : palette.cardBorder}`,
                      color: active ? accent : palette.fgSecondary,
                      fontWeight: 700,
                      fontSize: '0.8em',
                    }}
                  >
                    {st}
                  </div>
                  {idx < steps.length - 1 && (
                    <div style={{ flex: 1, height: '2px', background: active ? accent : trackBg }} />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        );
      }

      case 'LockSecurity': {
        const locked = localProgress > 0.28;
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: `${Math.max(34, mu * 8)}px`,
                height: `${Math.max(34, mu * 8)}px`,
                borderRadius: '10px',
                background: `${accent}22`,
                border: `1.5px solid ${accent}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                color: accent,
              }}
            >
              {locked ? '✓' : '•'}
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.92em' }}>{locked ? 'Snapshot Verified' : 'Verifying...'}</div>
              <div style={{ fontSize: '0.76em', color: palette.fgSecondary, fontFamily: 'var(--m2m-font-mono)' }}>
                SHA-256 · Immutable
              </div>
            </div>
          </div>
        );
      }

      case 'ToggleChoice': {
        const on = localProgress > 0.25;
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontWeight: 600 }}>{on ? 'Zero-Drift Mode Enabled' : 'Standard Mode'}</span>
            <div
              style={{
                width: `${Math.max(40, mu * 9.5)}px`,
                height: `${Math.max(22, mu * 5.2)}px`,
                borderRadius: '999px',
                background: on ? accent : trackBg,
                padding: '3px',
                display: 'flex',
                justifyContent: on ? 'flex-end' : 'flex-start',
                transition: 'all 180ms ease',
              }}
            >
              <div style={{ width: `${Math.max(16, mu * 3.8)}px`, height: `${Math.max(16, mu * 3.8)}px`, borderRadius: '50%', background: '#FFF' }} />
            </div>
          </div>
        );
      }

      case 'ChatSequence': {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.82em' }}>
            <div style={{ alignSelf: 'flex-start', padding: '6px 10px', borderRadius: '10px 10px 10px 2px', background: trackBg }}>
              Ship hotfix to all edge nodes?
            </div>
            <div
              style={{
                alignSelf: 'flex-end',
                padding: '6px 10px',
                borderRadius: '10px 10px 2px 10px',
                background: accent,
                color: '#FFF',
                opacity: clamp((localProgress - 0.2) * 3, 0, 1),
              }}
            >
              Deployed in 1.4s · 0 errors
            </div>
          </div>
        );
      }

      case 'BentoRevealGrid':
      case 'JitterGrid': {
        const tiles = ['99.98%', '14ms', '4K 60', 'Zero Drift'];
        return (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '7px' }}>
            {tiles.map((tLabel, idx) => {
              const show = clamp((localProgress - idx * 0.1) * 3, 0, 1);
              return (
                <div
                  key={tLabel}
                  style={{
                    padding: '8px',
                    borderRadius: '8px',
                    background: idx === 0 ? `${accent}24` : trackBg,
                    border: `1px solid ${idx === 0 ? accent : 'transparent'}`,
                    fontWeight: 700,
                    fontSize: '0.84em',
                    textAlign: 'center',
                    opacity: show,
                    transform: `scale(${0.88 + 0.12 * show})`,
                  }}
                >
                  {tLabel}
                </div>
              );
            })}
          </div>
        );
      }

      case 'LayeredStackFan': {
        return (
          <div style={{ position: 'relative', height: `${Math.max(58, mu * 14)}px`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {[-1, 0, 1].map((offset) => (
              <div
                key={offset}
                style={{
                  position: 'absolute',
                  width: '72%',
                  height: '78%',
                  borderRadius: '10px',
                  background: offset === 0 ? accent : trackBg,
                  color: offset === 0 ? '#FFF' : palette.fgPrimary,
                  border: `1px solid ${palette.cardBorder}`,
                  transform: `translateX(${offset * eased * 18}%) rotate(${offset * eased * 6}deg)`,
                  zIndex: offset === 0 ? 3 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  fontSize: '0.82em',
                }}
              >
                {offset === 0 ? 'Active Layer' : ''}
              </div>
            ))}
          </div>
        );
      }

      case 'DeviceFrameCard': {
        return (
          <div
            style={{
              borderRadius: '12px',
              border: `2px solid ${palette.cardBorder}`,
              padding: '8px',
              background: palette.isDarkStage ? '#0E121B' : '#F7F9FC',
            }}
          >
            <div style={{ width: '26%', height: '4px', borderRadius: '999px', background: trackBg, margin: '0 auto 8px' }} />
            <div style={{ height: `${Math.max(38, mu * 9)}px`, borderRadius: '7px', background: `linear-gradient(135deg, ${accent}33, ${accent2}22)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.82em', color: accent }}>
              Interactive Preview
            </div>
          </div>
        );
      }

      case 'ClayDominoChain': {
        return (
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-around', height: `${Math.max(54, mu * 13)}px` }}>
            {[0, 1, 2, 3, 4].map((idx) => {
              const tip = clamp((localProgress - idx * 0.12) * 3.2, 0, 1) * 34;
              return (
                <div
                  key={idx}
                  style={{
                    width: `${Math.max(10, mu * 2.5)}px`,
                    height: '86%',
                    borderRadius: '6px',
                    background: idx % 2 === 0 ? accent : accent2,
                    transformOrigin: 'bottom right',
                    transform: `rotate(${tip}deg)`,
                    boxShadow: 'inset 2px 2px 4px rgba(255,255,255,0.35)',
                  }}
                />
              );
            })}
          </div>
        );
      }

      case 'ExpressiveClayOrb': {
        const squash = 1 + Math.sin(localTimeSec * 4.5) * 0.08 + puppetWarp * 0.15;
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: `${Math.max(60, mu * 14)}px` }}>
            <div
              style={{
                width: `${Math.max(46, mu * 11)}px`,
                height: `${Math.max(46, mu * 11)}px`,
                borderRadius: '50%',
                background: `radial-gradient(circle at 32% 28%, #FFFFFF99 0%, ${accent} 58%, #1E1038 100%)`,
                transform: `scale(${squash.toFixed(3)}, ${(2 - squash).toFixed(3)})`,
                boxShadow: `0 12px 24px ${accent}44`,
              }}
            />
          </div>
        );
      }

      case 'FocusSpotlight': {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ opacity: 0.3, filter: 'blur(1.5px)', fontSize: '0.8em' }}> Distracting background noise</div>
            <div style={{ padding: '6px 10px', borderRadius: '8px', border: `1.5px solid ${accent}`, fontWeight: 700, color: accent }}>
              One Clear Focal Signal
            </div>
          </div>
        );
      }

      case 'Text3DMonument': {
        return (
          <div
            style={{
              textAlign: 'center',
              fontSize: '1.7em',
              fontWeight: 900,
              letterSpacing: '-0.04em',
              color: palette.fgPrimary,
              textShadow: `1px 1px 0 ${accent}, 2px 2px 0 ${accent}, 3px 3px 0 ${accent}, 4px 6px 14px rgba(0,0,0,0.35)`,
            }}
          >
            DEPTH 3D
          </div>
        );
      }
    }
  };

  return (
    <div style={shellStyle}>
      {title && (
        <div
          style={{
            fontSize: '0.76em',
            fontWeight: 700,
            color: palette.fgSecondary,
            marginBottom: '8px',
            letterSpacing: '0.02em',
          }}
        >
          {title}
        </div>
      )}
      {renderBody()}
    </div>
  );
};
