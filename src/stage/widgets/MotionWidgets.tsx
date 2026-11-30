import React from 'react';
import type { CardWidgetKind, WidgetData } from '../../types/motionDoc';
import { clamp, easeOutQuint, springEval } from '../physics';
import type { AccessibleStagePalette } from '../stageContrast';

export interface WidgetFieldDescriptor {
  primaryLabel?: string;
  secondaryLabel?: string;
  itemsLabel?: string;
  valuesLabel?: string;
}

export const WIDGET_FIELD_CONFIG: Record<Exclude<CardWidgetKind, 'none'>, WidgetFieldDescriptor> = {
  DualRailEasing: {
    primaryLabel: 'Bottom Track Label (Spring)',
    secondaryLabel: 'Top Track Label (Linear)',
  },
  TimelineKeyframes: {
    itemsLabel: 'Timeline Track Names (one per line)',
  },
  CodeDiffWindow: {
    itemsLabel: 'Code Lines (start with - or + per line)',
  },
  SparklineTrend: {
    primaryLabel: 'Metric Caption (Left)',
    secondaryLabel: 'Target Readout (Right)',
    valuesLabel: 'Curve Heights (comma-separated 0..100)',
  },
  BarGrowth: {
    primaryLabel: 'Axis Caption (Optional)',
    valuesLabel: 'Bar Heights % (comma-separated, e.g. 38, 56, 48, 78, 96)',
  },
  StaggerBars: {
    primaryLabel: 'Axis Caption (Optional)',
    valuesLabel: 'Bar Heights % (comma-separated, e.g. 30, 52, 74, 92)',
  },
  OdometerStat: {
    primaryLabel: 'Target Value (e.g. 94% or $1.8M)',
    secondaryLabel: 'Supporting Label',
  },
  BeforeAfterWipe: {
    primaryLabel: 'Left Reveal Text (After)',
    secondaryLabel: 'Right Base Text (Before)',
  },
  ProcessFlow: {
    itemsLabel: 'Flow Steps (one pill per line)',
  },
  LockSecurity: {
    primaryLabel: 'Verified Headline',
    secondaryLabel: 'Badge Subtext',
  },
  ToggleChoice: {
    primaryLabel: 'Active State Text',
    secondaryLabel: 'Initial State Text',
  },
  ChatSequence: {
    itemsLabel: 'Chat Bubbles (one message per line)',
  },
  BentoRevealGrid: {
    itemsLabel: 'Grid Tile Labels (one tile per line, 2–6 tiles)',
  },
  JitterGrid: {
    itemsLabel: 'Kinetic Tile Labels (one tile per line, 2–6 tiles)',
  },
  LayeredStackFan: {
    primaryLabel: 'Front Card Title',
    secondaryLabel: 'Front Card Subtitle',
  },
  DeviceFrameCard: {
    primaryLabel: 'Screen Headline',
    secondaryLabel: 'Top URL / App Bar Label',
  },
  ClayDominoChain: {
    primaryLabel: 'Caption Under Dominoes (Optional)',
    valuesLabel: 'Domino Count (comma list orheights, e.g. 85, 85, 85, 85, 85)',
  },
  ExpressiveClayOrb: {
    primaryLabel: 'Orb Label / Badge (Optional)',
  },
  FocusSpotlight: {
    primaryLabel: 'Highlighted Focal Signal',
    secondaryLabel: 'Blurred Background Line',
  },
  Text3DMonument: {
    primaryLabel: '3D Extruded Hero Text',
    secondaryLabel: 'Optional Subtitle Below',
  },
};

export function getDefaultWidgetData(kind: CardWidgetKind): Required<WidgetData> {
  switch (kind) {
    case 'DualRailEasing':
      return { primaryText: 'Spring Physics', secondaryText: 'Linear', items: [], values: [] };
    case 'TimelineKeyframes':
      return {
        primaryText: '',
        secondaryText: '',
        items: ['Camera Orbit', 'Headline Mask', 'Foley Transient'],
        values: [58, 66, 42],
      };
    case 'CodeDiffWindow':
      return {
        primaryText: '',
        secondaryText: '',
        items: [
          '- await manualDeploy(region);',
          '+ edgeCanary.rollout({ zeroDowntime: true });',
          '+ verifyP99Latency("< 18ms");',
        ],
        values: [],
      };
    case 'SparklineTrend':
      return {
        primaryText: 'Global Edge P99',
        secondaryText: '18ms',
        items: [],
        values: [72, 66, 68, 52, 46, 32, 22, 14],
      };
    case 'BarGrowth':
    case 'StaggerBars':
      return {
        primaryText: '',
        secondaryText: '',
        items: [],
        values: [38, 56, 48, 78, 96],
      };
    case 'OdometerStat':
      return { primaryText: '94%', secondaryText: 'Measured Lift', items: [], values: [] };
    case 'BeforeAfterWipe':
      return { primaryText: 'After', secondaryText: 'Before', items: [], values: [] };
    case 'ProcessFlow':
      return { primaryText: '', secondaryText: '', items: ['Ingest', 'Verify', 'Live'], values: [] };
    case 'LockSecurity':
      return { primaryText: 'Snapshot Verified', secondaryText: 'SHA-256 · Immutable', items: [], values: [] };
    case 'ToggleChoice':
      return { primaryText: 'Zero-Drift Mode Enabled', secondaryText: 'Standard Mode', items: [], values: [] };
    case 'ChatSequence':
      return {
        primaryText: '',
        secondaryText: '',
        items: ['Ship hotfix to all edge nodes?', 'Deployed in 1.4s · 0 errors'],
        values: [],
      };
    case 'BentoRevealGrid':
    case 'JitterGrid':
      return {
        primaryText: '',
        secondaryText: '',
        items: ['99.98%', '14ms', '4K 60', 'Zero Drift'],
        values: [],
      };
    case 'LayeredStackFan':
      return { primaryText: 'Active Layer', secondaryText: '', items: [], values: [] };
    case 'DeviceFrameCard':
      return { primaryText: 'Interactive Preview', secondaryText: 'app.yourdomain.com', items: [], values: [] };
    case 'ClayDominoChain':
      return { primaryText: '', secondaryText: '', items: [], values: [86, 86, 86, 86, 86] };
    case 'ExpressiveClayOrb':
      return { primaryText: '', secondaryText: '', items: [], values: [] };
    case 'FocusSpotlight':
      return {
        primaryText: 'One Clear Focal Signal',
        secondaryText: 'Distracting background noise',
        items: [],
        values: [],
      };
    case 'Text3DMonument':
      return { primaryText: 'DEPTH 3D', secondaryText: '', items: [], values: [] };
    default:
      return { primaryText: '', secondaryText: '', items: [], values: [] };
  }
}

interface MotionWidgetProps {
  kind: CardWidgetKind;
  title?: string;
  widgetData?: WidgetData;
  cardChrome?: 'glass' | 'solid' | 'minimal';
  heightScale?: number;
  customAccent?: string;
  localProgress: number; // 0..1 across beat
  localTimeSec: number;
  palette: AccessibleStagePalette;
  mu: number;
  puppetWarp?: number;
}

export const MotionWidgetCard: React.FC<MotionWidgetProps> = ({
  kind,
  title,
  widgetData,
  cardChrome = 'glass',
  heightScale = 1,
  customAccent,
  localProgress,
  localTimeSec,
  palette,
  mu,
  puppetWarp = 0,
}) => {
  if (kind === 'none') return null;

  const defaults = getDefaultWidgetData(kind);
  const primaryText = widgetData?.primaryText ?? defaults.primaryText;
  const secondaryText = widgetData?.secondaryText ?? defaults.secondaryText;
  const items = widgetData?.items && widgetData.items.length > 0 ? widgetData.items : defaults.items;
  const values = widgetData?.values && widgetData.values.length > 0 ? widgetData.values : defaults.values;

  const p = clamp(localProgress * 1.35, 0, 1);
  const eased = easeOutQuint(p);
  const spring = clamp(springEval(localTimeSec, { stiffness: 210, damping: 18 }), 0, 1.12);
  const accent = customAccent || palette.fgAccent;
  const accent2 = palette.fgAccent2;
  const trackBg = palette.isDarkStage ? 'rgba(255,255,255,0.09)' : 'rgba(11,13,20,0.08)';
  const radius = mu * 2.8;
  const hMul = clamp(heightScale, 0.45, 2.8);

  const baseFontPx = Math.max(11, mu * 2.85);

  const shellStyle: React.CSSProperties =
    cardChrome === 'minimal'
      ? {
          width: '100%',
          padding: `${mu * 1.2 * hMul}px`,
          color: palette.fgPrimary,
          fontSize: `${baseFontPx}px`,
        }
      : {
          width: '100%',
          background:
            cardChrome === 'solid'
              ? palette.isDarkStage
                ? '#151926'
                : '#FFFFFF'
              : palette.cardBg,
          border: `1px solid ${palette.cardBorder}`,
          borderRadius: `${radius}px`,
          padding: `${mu * 2.9 * hMul}px ${mu * 3.1}px`,
          boxShadow: palette.isDarkStage
            ? '0 16px 38px rgba(0,0,0,0.46)'
            : '0 12px 30px rgba(12,16,28,0.09)',
          backdropFilter: cardChrome === 'glass' ? 'blur(12px)' : undefined,
          color: palette.fgPrimary,
          fontSize: `${baseFontPx}px`,
        };

  const renderBody = () => {
    switch (kind) {
      case 'DualRailEasing': {
        const linearX = clamp(localProgress * 1.25, 0, 1) * 88;
        const springX = clamp(spring, 0, 1.04) * 88;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 2.1 * hMul}px` }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8em', color: palette.fgSecondary, marginBottom: `${mu * 0.7}px` }}>
                <span>{secondaryText || 'Linear'}</span>
                <span style={{ fontFamily: 'var(--m2m-font-mono)' }}>constant</span>
              </div>
              <div style={{ position: 'relative', height: `${mu * 2.2 * hMul}px`, background: trackBg, borderRadius: '999px' }}>
                <div
                  style={{
                    position: 'absolute',
                    left: `${linearX}%`,
                    top: '50%',
                    transform: 'translate(-50%, -50%)',
                    width: `${mu * 2.7}px`,
                    height: `${mu * 2.7}px`,
                    borderRadius: '50%',
                    background: palette.fgSecondary,
                  }}
                />
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8em', color: accent, fontWeight: 700, marginBottom: `${mu * 0.7}px` }}>
                <span>{primaryText || 'Spring Physics'}</span>
                <span style={{ fontFamily: 'var(--m2m-font-mono)' }}>ζ = 0.62</span>
              </div>
              <div style={{ position: 'relative', height: `${mu * 2.2 * hMul}px`, background: trackBg, borderRadius: '999px' }}>
                <div
                  style={{
                    position: 'absolute',
                    left: `${springX}%`,
                    top: '50%',
                    transform: 'translate(-50%, -50%)',
                    width: `${mu * 3.0}px`,
                    height: `${mu * 3.0}px`,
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 1.7 * hMul}px` }}>
            {items.map((label, idx) => {
              const start = (idx * 14) % 45;
              const widthBase = values[idx] ?? 58;
              const col = idx % 2 === 0 ? accent : accent2;
              return (
                <div key={`${label}-${idx}`} style={{ display: 'flex', alignItems: 'center', gap: `${mu * 1.5}px` }}>
                  <span style={{ width: '38%', fontSize: '0.78em', color: palette.fgSecondary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {label}
                  </span>
                  <div style={{ flex: 1, position: 'relative', height: `${mu * 1.9 * hMul}px`, background: trackBg, borderRadius: '6px' }}>
                    <div
                      style={{
                        position: 'absolute',
                        left: `${start}%`,
                        width: `${Math.min(100 - start, widthBase * eased)}%`,
                        top: 0,
                        bottom: 0,
                        borderRadius: '6px',
                        background: col,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        );
      }

      case 'CodeDiffWindow': {
        return (
          <div style={{ fontFamily: 'var(--m2m-font-mono)', fontSize: '0.76em', display: 'flex', flexDirection: 'column', gap: `${mu * 0.9 * hMul}px` }}>
            <div style={{ display: 'flex', gap: `${mu * 0.9}px`, marginBottom: `${mu * 0.4}px` }}>
              <span style={{ width: `${mu * 1.4}px`, height: `${mu * 1.4}px`, borderRadius: '50%', background: '#F43F5E' }} />
              <span style={{ width: `${mu * 1.4}px`, height: `${mu * 1.4}px`, borderRadius: '50%', background: '#F59E0B' }} />
              <span style={{ width: `${mu * 1.4}px`, height: `${mu * 1.4}px`, borderRadius: '50%', background: '#10B981' }} />
            </div>
            {items.map((rawLine, idx) => {
              const trimmed = rawLine.trim();
              const isRemove = trimmed.startsWith('-');
              const isAdd = trimmed.startsWith('+');
              const color = isRemove ? '#F43F5E' : isAdd ? '#10B981' : palette.fgPrimary;
              const bg = isRemove
                ? 'rgba(244,63,94,0.12)'
                : isAdd
                ? 'rgba(16,185,129,0.14)'
                : trackBg;
              const show = clamp((localProgress - idx * 0.14) * 3.2, 0, 1);
              return (
                <div
                  key={idx}
                  style={{
                    padding: `${mu * 0.7 * hMul}px ${mu * 1.2}px`,
                    borderRadius: `${mu * 1.1}px`,
                    background: bg,
                    color,
                    opacity: show,
                    transform: `translateX(${(1 - show) * 10}px)`,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {trimmed}
                </div>
              );
            })}
          </div>
        );
      }

      case 'SparklineTrend': {
        const pts = values.length >= 2 ? values : [18, 34, 29, 54, 62, 78, 86, 96];
        const minVal = Math.min(...pts);
        const maxVal = Math.max(...pts);
        const span = Math.max(maxVal - minVal, 1);
        // Map higher numeric values cleanly toward top (y=12) and lower values toward bottom (y=68)
        const svgCoords = pts.map((v, idx) => {
          const cx = (idx / (pts.length - 1)) * 200;
          const norm = maxVal === minVal ? 0.55 : (v - minVal) / span;
          const cy = 68 - norm * 56;
          return { cx, cy };
        });
        const pathD = svgCoords
          .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.cx.toFixed(1)} ${pt.cy.toFixed(1)}`)
          .join(' ');
        const areaD = `${pathD} L 200 78 L 0 78 Z`;
        const dashOffset = Math.round((1 - eased) * 320);
        const activeIdx = Math.min(svgCoords.length - 1, Math.floor(eased * (svgCoords.length - 1)));
        const activePt = svgCoords[activeIdx];
        const gradId = `m2m-spark-${Math.abs(pts[0] ?? 1)}`;
        return (
          <div>
            <svg viewBox="0 0 200 84" style={{ width: '100%', height: `${Math.max(54, mu * 12 * hMul)}px`, overflow: 'visible' }}>
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={accent} stopOpacity="0.32" />
                  <stop offset="100%" stopColor={accent} stopOpacity="0.0" />
                </linearGradient>
              </defs>
              <line x1="0" y1="24" x2="200" y2="24" stroke={trackBg} strokeWidth="1" strokeDasharray="3 3" />
              <line x1="0" y1="52" x2="200" y2="52" stroke={trackBg} strokeWidth="1" strokeDasharray="3 3" />
              <path d={areaD} fill={`url(#${gradId})`} opacity={eased} />
              <path
                d={pathD}
                fill="none"
                stroke={accent}
                strokeWidth="3.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="320"
                strokeDashoffset={dashOffset}
              />
              <circle cx={activePt.cx} cy={activePt.cy} r="6" fill={accent2} />
              <circle cx={activePt.cx} cy={activePt.cy} r="11" fill={accent2} opacity="0.24" />
            </svg>
            {(primaryText || secondaryText) && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.86em', marginTop: `${mu * 0.8}px`, color: palette.fgSecondary }}>
                <span style={{ fontWeight: 600 }}>{primaryText}</span>
                <strong style={{ color: accent, fontFamily: 'var(--m2m-font-mono)', fontSize: '1.05em' }}>{secondaryText}</strong>
              </div>
            )}
          </div>
        );
      }

      case 'BarGrowth':
      case 'StaggerBars': {
        const heights = values.length > 0 ? values : [38, 56, 48, 78, 96];
        return (
          <div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '7%', height: `${mu * 12.5 * hMul}px`, paddingTop: `${mu * 1}px` }}>
              {heights.map((hPct, i) => {
                const norm = clamp(hPct, 5, 100) / 100;
                const barP = clamp((localProgress - i * 0.08) * 2.2, 0, 1);
                return (
                  <div
                    key={i}
                    style={{
                      flex: 1,
                      height: `${Math.max(10, Math.round(norm * easeOutQuint(barP) * 100))}%`,
                      borderRadius: `${mu * 1.1}px ${mu * 1.1}px ${mu * 0.5}px ${mu * 0.5}px`,
                      background: i === heights.length - 1 ? accent : accent2,
                      opacity: i === heights.length - 1 ? 1 : 0.68,
                    }}
                  />
                );
              })}
            </div>
            {primaryText && (
              <div style={{ marginTop: `${mu * 1.1}px`, fontSize: '0.76em', color: palette.fgSecondary, textAlign: 'right' }}>
                {primaryText}
              </div>
            )}
          </div>
        );
      }

      case 'OdometerStat': {
        const match = (primaryText || '94%').match(/^([^0-9+-]*)([+-]?\d+(?:\.\d+)?)(.*)$/);
        let renderedVal = primaryText || '94%';
        if (match) {
          const [, prefix, numStr, suffix] = match;
          const num = parseFloat(numStr);
          const decimals = numStr.includes('.') ? numStr.split('.')[1].length : 0;
          renderedVal = `${prefix}${(num * eased).toFixed(decimals)}${suffix}`;
        }
        return (
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: `${mu * 2}px`, padding: `${mu * 0.6 * hMul}px 0` }}>
            <span
              style={{
                fontSize: '2.25em',
                fontWeight: 800,
                color: accent,
                fontFamily: 'var(--m2m-font-mono)',
                fontVariantNumeric: 'tabular-nums',
                letterSpacing: '-0.04em',
              }}
            >
              {renderedVal}
            </span>
            {secondaryText && <span style={{ fontSize: '0.85em', color: palette.fgSecondary }}>{secondaryText}</span>}
          </div>
        );
      }

      case 'BeforeAfterWipe': {
        const split = Math.round(25 + eased * 50);
        return (
          <div
            style={{
              position: 'relative',
              height: `${mu * 12.5 * hMul}px`,
              borderRadius: `${mu * 1.8}px`,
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
                paddingRight: `${mu * 2.2}px`,
                fontSize: '0.84em',
                color: palette.fgSecondary,
              }}
            >
              {secondaryText || 'Before'}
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
                paddingLeft: `${mu * 2.2}px`,
                fontWeight: 700,
                color: palette.fgPrimary,
                fontSize: '0.86em',
                overflow: 'hidden',
                whiteSpace: 'nowrap',
              }}
            >
              {primaryText || 'After'}
            </div>
          </div>
        );
      }

      case 'ProcessFlow': {
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: `${mu * 1.2}px`, padding: `${mu * 0.8 * hMul}px 0` }}>
            {items.map((st, idx) => {
              const active = localProgress >= idx * (0.75 / Math.max(1, items.length));
              return (
                <React.Fragment key={`${st}-${idx}`}>
                  <div
                    style={{
                      padding: `${mu * 1.1 * hMul}px ${mu * 2.0}px`,
                      borderRadius: '999px',
                      background: active ? `${accent}26` : trackBg,
                      border: `1px solid ${active ? accent : palette.cardBorder}`,
                      color: active ? accent : palette.fgSecondary,
                      fontWeight: 700,
                      fontSize: '0.8em',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {st}
                  </div>
                  {idx < items.length - 1 && (
                    <div style={{ flex: 1, height: '2px', background: active ? accent : trackBg }} />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        );
      }

      case 'LockSecurity': {
        const locked = localProgress > 0.22;
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: `${mu * 2.2}px`, padding: `${mu * 0.6 * hMul}px 0` }}>
            <div
              style={{
                width: `${mu * 7.4}px`,
                height: `${mu * 7.4}px`,
                borderRadius: `${mu * 1.8}px`,
                background: `${accent}22`,
                border: `1.5px solid ${accent}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                color: accent,
                flexShrink: 0,
              }}
            >
              {locked ? '✓' : '•'}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: '0.92em' }}>
                {locked ? primaryText || 'Snapshot Verified' : 'Verifying...'}
              </div>
              {secondaryText && (
                <div style={{ fontSize: '0.76em', color: palette.fgSecondary, fontFamily: 'var(--m2m-font-mono)' }}>
                  {secondaryText}
                </div>
              )}
            </div>
          </div>
        );
      }

      case 'ToggleChoice': {
        const on = localProgress > 0.25;
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: `${mu * 2}px`, padding: `${mu * 0.6 * hMul}px 0` }}>
            <span style={{ fontWeight: 600 }}>{on ? primaryText || 'Enabled' : secondaryText || 'Disabled'}</span>
            <div
              style={{
                width: `${mu * 8.8}px`,
                height: `${mu * 4.8}px`,
                borderRadius: '999px',
                background: on ? accent : trackBg,
                padding: `${mu * 0.55}px`,
                display: 'flex',
                justifyContent: on ? 'flex-end' : 'flex-start',
                flexShrink: 0,
              }}
            >
              <div style={{ width: `${mu * 3.7}px`, height: `${mu * 3.7}px`, borderRadius: '50%', background: '#FFF' }} />
            </div>
          </div>
        );
      }

      case 'ChatSequence': {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 1.3 * hMul}px`, fontSize: '0.82em' }}>
            {items.map((msg, idx) => {
              const isReply = idx % 2 === 1;
              const show = idx === 0 ? 1 : clamp((localProgress - idx * 0.18) * 3, 0, 1);
              return (
                <div
                  key={idx}
                  style={{
                    alignSelf: isReply ? 'flex-end' : 'flex-start',
                    maxWidth: '88%',
                    padding: `${mu * 1.2 * hMul}px ${mu * 2.0}px`,
                    borderRadius: isReply
                      ? `${mu * 2}px ${mu * 2}px ${mu * 0.4}px ${mu * 2}px`
                      : `${mu * 2}px ${mu * 2}px ${mu * 2}px ${mu * 0.4}px`,
                    background: isReply ? accent : trackBg,
                    color: isReply ? '#FFF' : palette.fgPrimary,
                    opacity: show,
                    transform: `translateY(${(1 - show) * 6}px)`,
                  }}
                >
                  {msg}
                </div>
              );
            })}
          </div>
        );
      }

      case 'BentoRevealGrid':
      case 'JitterGrid': {
        return (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: `${mu * 1.4}px` }}>
            {items.map((tLabel, idx) => {
              const show = clamp((localProgress - idx * 0.1) * 3, 0, 1);
              return (
                <div
                  key={`${tLabel}-${idx}`}
                  style={{
                    padding: `${mu * 1.7 * hMul}px ${mu * 1.4}px`,
                    borderRadius: `${mu * 1.5}px`,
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
          <div style={{ position: 'relative', height: `${mu * 14 * hMul}px`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {[-1, 0, 1].map((offset) => (
              <div
                key={offset}
                style={{
                  position: 'absolute',
                  width: '74%',
                  height: '80%',
                  borderRadius: `${mu * 1.8}px`,
                  background: offset === 0 ? accent : trackBg,
                  color: offset === 0 ? '#FFF' : palette.fgPrimary,
                  border: `1px solid ${palette.cardBorder}`,
                  transform: `translateX(${offset * eased * 18}%) rotate(${offset * eased * 6}deg)`,
                  zIndex: offset === 0 ? 3 : 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  fontSize: '0.84em',
                  padding: `${mu * 1}px`,
                  textAlign: 'center',
                }}
              >
                {offset === 0 ? (
                  <>
                    <span>{primaryText || 'Active Layer'}</span>
                    {secondaryText && <span style={{ fontSize: '0.78em', opacity: 0.85, fontWeight: 500 }}>{secondaryText}</span>}
                  </>
                ) : null}
              </div>
            ))}
          </div>
        );
      }

      case 'DeviceFrameCard': {
        return (
          <div
            style={{
              borderRadius: `${mu * 2.2}px`,
              border: `2px solid ${palette.cardBorder}`,
              padding: `${mu * 1.6}px`,
              background: palette.isDarkStage ? '#0E121B' : '#F7F9FC',
            }}
          >
            <div
              style={{
                padding: `${mu * 0.5}px ${mu * 1.4}px`,
                borderRadius: '999px',
                background: trackBg,
                margin: `0 auto ${mu * 1.4}px`,
                fontSize: '0.68em',
                color: palette.fgSecondary,
                textAlign: 'center',
                fontFamily: 'var(--m2m-font-mono)',
                maxWidth: '75%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {secondaryText || 'app.yourdomain.com'}
            </div>
            <div
              style={{
                height: `${mu * 9.5 * hMul}px`,
                borderRadius: `${mu * 1.4}px`,
                background: `linear-gradient(135deg, ${accent}33, ${accent2}22)`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '0.86em',
                color: accent,
                textAlign: 'center',
                padding: `0 ${mu * 1.5}px`,
              }}
            >
              {primaryText || 'Interactive Preview'}
            </div>
          </div>
        );
      }

      case 'ClayDominoChain': {
        const dominoHeights = values.length > 0 ? values : [86, 86, 86, 86, 86];
        return (
          <div>
            <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-around', height: `${mu * 12.5 * hMul}px` }}>
              {dominoHeights.map((hPct, idx) => {
                const tip = clamp((localProgress - idx * 0.12) * 3.2, 0, 1) * 34;
                return (
                  <div
                    key={idx}
                    style={{
                      width: `${mu * 2.5}px`,
                      height: `${clamp(hPct, 25, 100)}%`,
                      borderRadius: `${mu * 1.1}px`,
                      background: idx % 2 === 0 ? accent : accent2,
                      transformOrigin: 'bottom right',
                      transform: `rotate(${tip}deg)`,
                      boxShadow: 'inset 2px 2px 4px rgba(255,255,255,0.35)',
                    }}
                  />
                );
              })}
            </div>
            {primaryText && (
              <div style={{ marginTop: `${mu * 1.2}px`, textAlign: 'center', fontSize: '0.78em', color: palette.fgSecondary }}>
                {primaryText}
              </div>
            )}
          </div>
        );
      }

      case 'ExpressiveClayOrb': {
        const squash = 1 + Math.sin(localTimeSec * 4.5) * 0.08 + puppetWarp * 0.15;
        const d = mu * 11 * hMul;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: `${mu * 1.4}px`, padding: `${mu * 1}px 0` }}>
            <div
              style={{
                width: `${d}px`,
                height: `${d}px`,
                borderRadius: '50%',
                background: `radial-gradient(circle at 32% 28%, #FFFFFF99 0%, ${accent} 58%, #1E1038 100%)`,
                transform: `scale(${squash.toFixed(3)}, ${(2 - squash).toFixed(3)})`,
                boxShadow: `0 12px 24px ${accent}44`,
              }}
            />
            {primaryText && <span style={{ fontWeight: 700, fontSize: '0.84em' }}>{primaryText}</span>}
          </div>
        );
      }

      case 'FocusSpotlight': {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 1.3 * hMul}px` }}>
            {secondaryText && (
              <div style={{ opacity: 0.35, filter: 'blur(1.2px)', fontSize: '0.8em' }}>{secondaryText}</div>
            )}
            <div
              style={{
                padding: `${mu * 1.3 * hMul}px ${mu * 2.0}px`,
                borderRadius: `${mu * 1.5}px`,
                border: `1.5px solid ${accent}`,
                fontWeight: 700,
                color: accent,
              }}
            >
              {primaryText || 'One Clear Focal Signal'}
            </div>
          </div>
        );
      }

      case 'Text3DMonument': {
        return (
          <div style={{ textAlign: 'center', padding: `${mu * 0.8 * hMul}px 0` }}>
            <div
              style={{
                fontSize: '1.75em',
                fontWeight: 900,
                letterSpacing: '-0.04em',
                color: palette.fgPrimary,
                textShadow: `1px 1px 0 ${accent}, 2px 2px 0 ${accent}, 3px 3px 0 ${accent}, 4px 6px 14px rgba(0,0,0,0.35)`,
              }}
            >
              {primaryText || 'DEPTH 3D'}
            </div>
            {secondaryText && (
              <div style={{ marginTop: `${mu * 1}px`, fontSize: '0.8em', color: palette.fgSecondary }}>
                {secondaryText}
              </div>
            )}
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
            marginBottom: `${mu * 1.5}px`,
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
