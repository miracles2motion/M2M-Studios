import React, { useId } from 'react';
import type { AspectRatio, CardWidgetKind, TypographyArchetype, WidgetData } from '../../types/motionDoc';
import { clamp, easeOutQuint, lerp, springEval } from '../physics';
import { countdownParts, formatAnimatedNumber, formatCountdownParts } from '../numericMotion';
import type { AccessibleStagePalette } from '../stageContrast';
import { ensureMinContrast } from '../stageContrast';
import { resolveStageFontStack } from '../../fonts/fontRegistry';
import {
  buildCatmullRomSegments,
  candleRevealProgress,
  candlestickModel,
  cubicSegmentsToSvgPath,
  donutSegments,
  sampleCatmullRomCurve,
  tabIndicatorState,
} from './chartModel';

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
  PromptSearchBar: {
    primaryLabel: 'Prompt / Search Query Text',
    secondaryLabel: 'Action Button Label',
  },
  CodeCollabWindow: {
    primaryLabel: 'File Name',
    secondaryLabel: 'Collaborator Names (comma-separated)',
    itemsLabel: 'Code Lines (one per line)',
  },
  BrowserFrame: {
    primaryLabel: 'URL Bar Text',
    secondaryLabel: 'Status Badge',
    itemsLabel: 'Card Items (one per line)',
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
  CountdownTimer: {
    primaryLabel: 'Countdown Headline (e.g. Registration closes in)',
    secondaryLabel: 'Target Label / Date (e.g. 15 DEC 2026)',
    valuesLabel: 'Time Remaining at Beat Start (days, hours, minutes, seconds)',
  },
  BeforeAfterWipe: {
    primaryLabel: 'Left Reveal Text (After)',
    secondaryLabel: 'Right Base Text (Before)',
  },
  ProcessFlow: {
    itemsLabel: 'Flow Steps (one pill per line)',
  },
  DonutRingChart: {
    primaryLabel: 'Centre Value (e.g. 72%)',
    secondaryLabel: 'Caption under the ring',
    itemsLabel: 'Segment Labels (one per line, optional)',
    valuesLabel: 'Segment Values (comma-separated, non-negative)',
  },
  CandlestickChart: {
    primaryLabel: 'Callout Badge (e.g. BUY)',
    secondaryLabel: 'Caption under the chart',
    valuesLabel: 'OHLC values: open,high,low,close per candle (comma-separated)',
  },
  TabIndicator: {
    primaryLabel: 'Unused (reserved)',
    itemsLabel: 'Tab Labels (one per line)',
    valuesLabel: 'Tab start seconds (one per tab, optional)',
  },
  NotificationToast: {
    primaryLabel: 'Alert Title',
    secondaryLabel: 'Metric Delta (e.g. +8.2%)',
    itemsLabel: 'Caption / time (first line)',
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
  FocusSpotlight: {
    primaryLabel: 'Highlighted Focal Signal',
    secondaryLabel: 'Blurred Background Line',
  },
};

export function getDefaultWidgetData(
  kind: CardWidgetKind
): Pick<Required<WidgetData>, 'primaryText' | 'secondaryText' | 'items' | 'values'> {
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
    case 'PromptSearchBar':
      return {
        primaryText: 'make the background a city at night',
        secondaryText: 'Generate',
        items: [],
        values: [],
      };
    case 'CodeCollabWindow':
      return {
        primaryText: 'index.tsx',
        secondaryText: 'Chanchal, Davo, Tejas',
        items: [
          'import { Stage } from "m2m";',
          'export const Scene = () => <Stage />;',
        ],
        values: [],
      };
    case 'BrowserFrame':
      return {
        primaryText: 'app.m2m.studio',
        secondaryText: 'Ready',
        items: ['Tasks sorted', 'Tickets booked'],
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
    case 'CountdownTimer':
      return {
        primaryText: 'Registration closes in',
        secondaryText: '15 DEC 2026',
        items: [],
        values: [14, 8, 42, 18],
      };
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
    case 'DonutRingChart':
      return {
        primaryText: '72%',
        secondaryText: 'Allocated',
        items: ['Core', 'Growth', 'Reserve'],
        values: [62, 23, 15],
      };
    case 'CandlestickChart':
      return {
        primaryText: 'BUY',
        secondaryText: 'Sample series · replace with real data',
        items: [],
        values: [100, 108, 98, 106, 106, 112, 104, 110, 110, 118, 107, 116, 116, 121, 112, 119],
      };
    case 'TabIndicator':
      return { primaryText: '', secondaryText: '', items: ['Step 1', 'Step 2', 'Step 3'], values: [] };
    case 'NotificationToast':
      return { primaryText: 'Price alert triggered', secondaryText: '+8.2%', items: ['Just now'], values: [] };
    case 'FocusSpotlight':
      return {
        primaryText: 'One Clear Focal Signal',
        secondaryText: 'Distracting background noise',
        items: [],
        values: [],
      };
    default:
      return { primaryText: '', secondaryText: '', items: [], values: [] };
  }
}

interface MotionWidgetProps {
  kind: CardWidgetKind;
  title?: string;
  widgetData?: WidgetData;
  cardChrome?: 'glass' | 'solid' | 'minimal' | 'none';
  heightScale?: number;
  customAccent?: string;
  localProgress: number; // 0..1 across beat
  localTimeSec: number;
  palette: AccessibleStagePalette;
  mu: number;
  aspectRatio?: AspectRatio;
  widthPct?: number;
  typographyArchetype?: TypographyArchetype;
  customFontName?: string;
  widgetCornerRadius?: number;
  widgetPadding?: number;
  widgetBgColor?: string;
  widgetBorderOpacity?: number;
  widgetAreaFill?: boolean;
  widgetArcSpanDeg?: number;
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
  aspectRatio = '9:16',
  widthPct = 78,
  typographyArchetype = 'geometricModern',
  customFontName,
  widgetCornerRadius,
  widgetPadding,
  widgetBgColor,
  widgetBorderOpacity,
  widgetAreaFill = true,
  widgetArcSpanDeg = 360,
}) => {
  const sparkUid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  if (kind === 'none') return null;
  const bodyFontFamily = resolveStageFontStack(typographyArchetype, 'body', customFontName).fontFamily;
  const monoFontFamily = resolveStageFontStack(typographyArchetype, 'mono', customFontName).fontFamily;

  const defaults = getDefaultWidgetData(kind);
  const primaryText = widgetData?.primaryText ?? defaults.primaryText;
  const secondaryText = widgetData?.secondaryText ?? defaults.secondaryText;
  const items =
    widgetData?.items && widgetData.items.length > 0
      ? widgetData.items
      : kind === 'ChatSequence' && (widgetData?.primaryText || widgetData?.secondaryText)
      ? [widgetData?.primaryText, widgetData?.secondaryText].filter((s): s is string => Boolean(s))
      : defaults.items;
  const values = widgetData?.values && widgetData.values.length > 0 ? widgetData.values : defaults.values;

  const isLandscapeCanvas =
    aspectRatio === '16:9' || aspectRatio === '4:3' || aspectRatio === '5:4';
  const isWideCard = isLandscapeCanvas && widthPct >= 34;
  const vDensity = isLandscapeCanvas ? 0.8 : 1.0;

  const revStart = widgetData?.revealStartSec ?? 0;
  const revDur = widgetData?.revealDurationSec;
  const p =
    revDur !== undefined
      ? clamp((localTimeSec - revStart) / Math.max(0.1, revDur), 0, 1)
      : clamp(Math.max(0, localProgress - (revStart > 0 ? revStart * 0.15 : 0)) * 1.35, 0, 1);
  const eased = easeOutQuint(p);
  const spring = clamp(springEval(localTimeSec, { stiffness: 210, damping: 18 }), 0, 1.12);
  const accent = customAccent || palette.fgAccent;
  const accent2 = palette.fgAccent2;
  const trackBg = palette.isDarkStage ? 'rgba(255,255,255,0.09)' : 'rgba(11,13,20,0.08)';
  const radius = widgetCornerRadius !== undefined ? widgetCornerRadius : mu * (isLandscapeCanvas ? 2.3 : 2.8);
  const hMul = clamp(heightScale, 0.1, 2.8) * vDensity;
  const padX = widgetPadding !== undefined ? widgetPadding : mu * 2.8;
  const padY = widgetPadding !== undefined ? widgetPadding * hMul : mu * 2.5 * hMul;
  const borderColor =
    widgetBorderOpacity !== undefined
      ? palette.isDarkStage
        ? `rgba(255,255,255,${clamp(widgetBorderOpacity, 0, 1).toFixed(2)})`
        : `rgba(15,23,42,${clamp(widgetBorderOpacity, 0, 1).toFixed(2)})`
      : palette.cardBorder;

  const baseFontPx = Math.max(10.5, mu * (isLandscapeCanvas ? 2.55 : 2.85));

  const shellStyle: React.CSSProperties =
    cardChrome === 'minimal' || cardChrome === 'none'
      ? {
          width: '100%',
          maxWidth: '100%',
          boxSizing: 'border-box',
          overflow: 'hidden',
          overflowWrap: 'break-word',
          padding: cardChrome === 'none' ? '0px' : `${widgetPadding !== undefined ? widgetPadding : mu * 1.2 * hMul}px`,
          borderRadius: `${radius}px`,
          color: palette.fgPrimary,
          fontSize: `${baseFontPx}px`,
          fontFamily: bodyFontFamily,
        }
      : {
          width: '100%',
          maxWidth: '100%',
          boxSizing: 'border-box',
          overflow: 'hidden',
          overflowWrap: 'break-word',
          background:
            widgetBgColor
              ? widgetBgColor
              : cardChrome === 'solid'
                ? palette.isDarkStage
                  ? '#151926'
                  : '#FFFFFF'
                : palette.cardBg,
          border: `1px solid ${borderColor}`,
          borderRadius: `${radius}px`,
          padding: `${padY}px ${padX}px`,
          boxShadow: palette.isDarkStage
            ? '0 18px 42px rgba(0,0,0,0.48)'
            : '0 12px 30px rgba(12,16,28,0.09)',
          backdropFilter: cardChrome === 'glass' ? 'blur(12px)' : undefined,
          color: palette.fgPrimary,
          fontSize: `${baseFontPx}px`,
          fontFamily: bodyFontFamily,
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
        const maxVal = values.length > 0 ? Math.max(...values) : 100;
        const minVal = values.length > 0 ? Math.min(...values) : 0;
        const isYearOrRawMetric = maxVal > 100;

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 1.35 * hMul}px`, minWidth: 0 }}>
            {items.map((label, idx) => {
              const rawVal = values[idx];
              const col = idx % 2 === 0 ? accent : accent2;

              if (isYearOrRawMetric) {
                const span = Math.max(1, maxVal - minVal);
                const frac =
                  rawVal !== undefined ? 0.28 + ((rawVal - minVal) / span) * 0.72 : 0.35 + idx * 0.2;
                return (
                  <div
                    key={`${label}-${idx}`}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1.15fr) minmax(0, 1fr)',
                      alignItems: 'center',
                      gap: `${mu * 1.2}px`,
                      minWidth: 0,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: `${mu * 0.8}px`, minWidth: 0 }}>
                      {rawVal !== undefined && (
                        <span
                          style={{
                            fontFamily: 'var(--m2m-font-mono)',
                            fontSize: '0.68em',
                            fontWeight: 700,
                            color: col,
                            background: `${col}1E`,
                            padding: `${mu * 0.25}px ${mu * 0.65}px`,
                            borderRadius: '4px',
                            flexShrink: 0,
                          }}
                        >
                          {rawVal}
                        </span>
                      )}
                      <span
                        style={{
                          fontSize: '0.76em',
                          color: palette.fgPrimary,
                          lineHeight: 1.25,
                          minWidth: 0,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                        }}
                      >
                        {label}
                      </span>
                    </div>
                    <div
                      style={{
                        position: 'relative',
                        height: `${mu * 1.55 * hMul}px`,
                        background: trackBg,
                        borderRadius: '999px',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${Math.min(100, Math.round(frac * eased * 100))}%`,
                          height: '100%',
                          borderRadius: '999px',
                          background: col,
                        }}
                      />
                    </div>
                  </div>
                );
              }

              const start = (idx * 12) % 36;
              const widthBase = clamp(rawVal ?? 58, 18, 92);
              return (
                <div key={`${label}-${idx}`} style={{ display: 'flex', alignItems: 'center', gap: `${mu * 1.3}px`, minWidth: 0 }}>
                  <span
                    style={{
                      width: '42%',
                      fontSize: '0.76em',
                      color: palette.fgSecondary,
                      lineHeight: 1.25,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                    }}
                  >
                    {label}
                  </span>
                  <div
                    style={{
                      flex: 1,
                      minWidth: 0,
                      position: 'relative',
                      height: `${mu * 1.8 * hMul}px`,
                      background: trackBg,
                      borderRadius: '6px',
                      overflow: 'hidden',
                    }}
                  >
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
            {(primaryText || secondaryText) && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: `${mu * 0.8}px`,
                  paddingTop: `${mu * 0.5}px`,
                  borderTop: `1px solid ${trackBg}`,
                  fontSize: '0.72em',
                  color: palette.fgSecondary,
                }}
              >
                {primaryText && <span style={{ fontFamily: 'var(--m2m-font-mono)', color: accent }}>{primaryText}</span>}
                {secondaryText && <span>{secondaryText}</span>}
              </div>
            )}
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

      case 'PromptSearchBar': {
        const typedLen = Math.floor(clamp(localProgress * 1.4, 0, 1) * primaryText.length);
        const shown = primaryText.slice(0, typedLen);
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: `${mu * 1.5}px`, padding: `${mu * 0.8}px ${mu * 1.2}px`, borderRadius: '999px', background: trackBg, border: `1px solid ${palette.cardBorder}` }}>
            <span style={{ fontSize: '0.86em', color: palette.fgPrimary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {shown}
              <span style={{ color: palette.fgAccent, fontWeight: 800 }}>|</span>
            </span>
            <span style={{ padding: `${mu * 0.7}px ${mu * 1.8}px`, borderRadius: '999px', background: palette.fgAccent, color: '#FFFFFF', fontSize: '0.74em', fontWeight: 700, flexShrink: 0 }}>
              {secondaryText || 'Run'}
            </span>
          </div>
        );
      }

      case 'CodeCollabWindow': {
        const cursors = (secondaryText || 'Alex, Sam').split(',').map((s) => s.trim()).filter(Boolean);
        const cursorColors = ['#EC4899', '#3B82F6', '#10B981'];
        return (
          <div style={{ fontFamily: 'var(--m2m-font-mono)', fontSize: '0.75em', display: 'flex', flexDirection: 'column', gap: `${mu * 0.9 * hMul}px`, position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: 0.75, fontSize: '0.88em' }}>
              <span>{primaryText || 'scene.tsx'}</span>
              <div style={{ display: 'flex', gap: '4px' }}>
                {cursors.slice(0, 3).map((name, i) => (
                  <span key={name} style={{ padding: '1px 6px', borderRadius: '999px', background: cursorColors[i % 3], color: '#FFFFFF', fontSize: '0.85em', fontWeight: 700 }}>
                    {name}
                  </span>
                ))}
              </div>
            </div>
            {items.map((line, i) => (
              <div key={i} style={{ padding: `${mu * 0.6}px ${mu * 1}px`, borderRadius: `${mu * 0.8}px`, background: trackBg, color: palette.fgPrimary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {line}
              </div>
            ))}
          </div>
        );
      }

      case 'BrowserFrame': {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 1.1 * hMul}px` }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: `${mu * 1.2}px`, paddingBottom: `${mu * 0.8}px`, borderBottom: `1px solid ${palette.cardBorder}` }}>
              <div style={{ display: 'flex', gap: `${mu * 0.7}px` }}>
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#F43F5E' }} />
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#F59E0B' }} />
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#10B981' }} />
              </div>
              <span style={{ flex: 1, textAlign: 'center', fontSize: '0.72em', padding: '2px 8px', borderRadius: '999px', background: trackBg, color: palette.fgSecondary }}>
                {primaryText || 'app.m2m.studio'}
              </span>
              <span style={{ fontSize: '0.7em', fontWeight: 700, color: '#10B981' }}>{secondaryText || 'Live'}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: `${mu * 1}px` }}>
              {items.slice(0, 4).map((it, i) => (
                <div key={i} style={{ padding: `${mu * 1.2}px`, borderRadius: `${mu * 1.2}px`, background: trackBg, fontSize: '0.78em', fontWeight: 600, color: palette.fgPrimary }}>
                  {it}
                </div>
              ))}
            </div>
          </div>
        );
      }

      case 'SparklineTrend': {
        const pts = values.length >= 2 ? values : [18, 34, 29, 54, 62, 78, 86, 96];
        const minVal = Math.min(...pts);
        const maxVal = Math.max(...pts);
        const span = Math.max(maxVal - minVal, 1);
        const svgCoords = pts.map((v, idx) => {
          const x = (idx / (pts.length - 1)) * 200;
          const norm = maxVal === minVal ? 0.55 : (v - minVal) / span;
          const y = 68 - norm * 56;
          return { x, y };
        });
        const segs = buildCatmullRomSegments(svgCoords);
        const pathD = cubicSegmentsToSvgPath(segs);
        const areaD = `${pathD} L 200 78 L 0 78 Z`;
        const { point: activePt } = sampleCatmullRomCurve(segs, eased);
        const gradId = `m2m-spark-${sparkUid}`;
        return (
          <div style={{ minWidth: 0 }}>
            <svg viewBox="-10 -4 220 92" style={{ width: '100%', height: `${Math.max(54, mu * 11.5 * hMul)}px`, overflow: 'hidden', display: 'block' }}>
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={accent} stopOpacity="0.32" />
                  <stop offset="100%" stopColor={accent} stopOpacity="0.0" />
                </linearGradient>
              </defs>
              <line x1="0" y1="24" x2="200" y2="24" stroke={trackBg} strokeWidth="1" strokeDasharray="3 3" />
              <line x1="0" y1="52" x2="200" y2="52" stroke={trackBg} strokeWidth="1" strokeDasharray="3 3" />
              {widgetAreaFill && <path d={areaD} fill={`url(#${gradId})`} opacity={eased} />}
              <path
                d={pathD}
                fill="none"
                stroke={accent}
                strokeWidth="3.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                pathLength={100}
                strokeDasharray="100"
                strokeDashoffset={Math.round((1 - eased) * 100)}
              />
              <circle cx={activePt.x} cy={activePt.y} r="5.5" fill={accent2} />
              <circle cx={activePt.x} cy={activePt.y} r="10" fill={accent2} opacity="0.24" />
            </svg>
            {(primaryText || secondaryText) && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  flexWrap: 'wrap',
                  gap: `${mu * 0.8}px`,
                  fontSize: '0.82em',
                  marginTop: `${mu * 0.8}px`,
                  color: palette.fgSecondary,
                  minWidth: 0,
                }}
              >
                <span style={{ fontWeight: 600, minWidth: 0 }}>{primaryText}</span>
                <strong style={{ color: accent, fontFamily: monoFontFamily, fontSize: '1.02em' }}>
                  {secondaryText}
                </strong>
              </div>
            )}
          </div>
        );
      }

      case 'BarGrowth':
      case 'StaggerBars': {
        const heights = values.length > 0 ? values : [38, 56, 48, 78, 96];
        const maxBar = Math.max(...heights);
        return (
          <div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6.5%', height: `${mu * 11.5 * hMul}px`, paddingTop: `${mu * 1}px` }}>
              {heights.map((hPct, i) => {
                const norm = clamp(hPct, 5, 100) / 100;
                const barP = clamp((localProgress - i * 0.08) * 2.2, 0, 1);
                const isPeak = i === heights.length - 1 || hPct >= maxBar;
                return (
                  <div
                    key={i}
                    style={{
                      flex: 1,
                      height: `${Math.max(10, Math.round(norm * easeOutQuint(barP) * 100))}%`,
                      borderRadius: `${mu * 1.4}px`,
                      background: isPeak ? accent : accent2,
                      opacity: isPeak ? 1 : 0.72,
                    }}
                  />
                );
              })}
            </div>
            {items.length > 0 && (
              <div style={{ display: 'flex', gap: '6.5%', marginTop: `${mu * 0.55}px` }}>
                {heights.map((_, i) => (
                  <span
                    key={i}
                    style={{
                      flex: 1,
                      fontFamily: monoFontFamily,
                      fontSize: '0.66em',
                      color: palette.fgSecondary,
                      textAlign: 'center',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {items[i] ?? ''}
                  </span>
                ))}
              </div>
            )}
            {(primaryText || secondaryText) && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: primaryText && secondaryText ? 'space-between' : 'flex-end',
                  alignItems: 'center',
                  marginTop: `${mu * 0.8}px`,
                  fontSize: '0.74em',
                  color: palette.fgSecondary,
                }}
              >
                {primaryText && (
                  <span style={{ fontFamily: secondaryText ? monoFontFamily : undefined, fontWeight: secondaryText ? 700 : 500, color: secondaryText ? accent : palette.fgSecondary }}>
                    {primaryText}
                  </span>
                )}
                {secondaryText && <span>{secondaryText}</span>}
              </div>
            )}
          </div>
        );
      }

      case 'OdometerStat': {
        const renderedVal = formatAnimatedNumber(primaryText || '94%', eased);
        const valScale = renderedVal.length > 7 ? '1.65em' : renderedVal.length > 5 ? '1.95em' : '2.25em';
        return (
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: `${mu * 1.2}px`,
              padding: `${mu * 0.5 * hMul}px 0`,
              minWidth: 0,
            }}
          >
            <span
              style={{
                fontSize: valScale,
                fontWeight: 800,
                color: accent,
                fontFamily: 'var(--m2m-font-mono)',
                fontVariantNumeric: 'tabular-nums',
                letterSpacing: '-0.04em',
                lineHeight: 1.05,
              }}
            >
              {renderedVal}
            </span>
            {secondaryText && (
              <span style={{ fontSize: '0.82em', color: palette.fgSecondary, lineHeight: 1.3 }}>
                {secondaryText}
              </span>
            )}
          </div>
        );
      }

      case 'CountdownTimer': {
        const cells = formatCountdownParts(countdownParts(values, localTimeSec));
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 1.25 * hMul}px`, minWidth: 0 }}>
            {(primaryText || secondaryText) && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  gap: `${mu * 1.2}px`,
                  flexWrap: 'wrap',
                  minWidth: 0,
                }}
              >
                {primaryText && (
                  <span style={{ fontWeight: 750, color: palette.fgPrimary, lineHeight: 1.2 }}>{primaryText}</span>
                )}
                {secondaryText && (
                  <span
                    style={{
                      fontFamily: 'var(--m2m-font-mono)',
                      fontSize: '0.72em',
                      fontWeight: 700,
                      letterSpacing: '0.08em',
                      color: accent,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {secondaryText}
                  </span>
                )}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: `${mu * 0.85}px` }}>
              {cells.map((cell, index) => (
                <div
                  key={cell.unit}
                  style={{
                    background: index === 3 ? `${accent}24` : trackBg,
                    border: `1px solid ${index === 3 ? `${accent}66` : palette.cardBorder}`,
                    borderRadius: `${mu * 1.25}px`,
                    padding: `${mu * 0.95 * hMul}px ${mu * 0.35}px ${mu * 0.75 * hMul}px`,
                    textAlign: 'center',
                    minWidth: 0,
                  }}
                >
                  <div
                    style={{
                      fontFamily: 'var(--m2m-font-mono)',
                      fontSize: '1.48em',
                      fontWeight: 800,
                      lineHeight: 1,
                      letterSpacing: '-0.045em',
                      fontVariantNumeric: 'tabular-nums',
                      color: index === 3 ? accent : palette.fgPrimary,
                    }}
                  >
                    {cell.value}
                  </div>
                  <div
                    style={{
                      marginTop: `${mu * 0.55}px`,
                      fontFamily: 'var(--m2m-font-mono)',
                      fontSize: '0.52em',
                      fontWeight: 700,
                      letterSpacing: '0.14em',
                      color: palette.fgSecondary,
                    }}
                  >
                    {cell.unit}
                  </div>
                </div>
              ))}
            </div>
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
        const totalChars = items.reduce((sum, s) => sum + s.length, 0);
        const maxItemLen = items.reduce((m, s) => Math.max(m, s.length), 0);

        // Dynamic Orientation Adaptation: On landscape/wide cards (16:9, 5:4, 4:3), lay out 2-4 steps
        // in a sleek horizontal multi-column step grid so cards never bloat vertically!
        if (isWideCard && items.length >= 2 && items.length <= 4) {
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 0.8}px`, minWidth: 0 }}>
              {(primaryText || secondaryText) && (
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: `${mu * 0.6}px`,
                    fontSize: '0.74em',
                    color: palette.fgSecondary,
                  }}
                >
                  {primaryText && <strong style={{ color: palette.fgPrimary }}>{primaryText}</strong>}
                  {secondaryText && <span style={{ fontFamily: 'var(--m2m-font-mono)', color: accent }}>{secondaryText}</span>}
                </div>
              )}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`,
                  gap: `${mu * 0.9}px`,
                  minWidth: 0,
                }}
              >
                {items.map((st, idx) => {
                  const active = localProgress >= idx * (0.75 / Math.max(1, items.length));
                  return (
                    <div
                      key={`${st}-${idx}`}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: `${mu * 0.55}px`,
                        padding: `${mu * 0.9}px ${mu * 1.0}px`,
                        borderRadius: `${mu * 1.2}px`,
                        background: active ? `${accent}22` : trackBg,
                        border: `1px solid ${active ? accent : palette.cardBorder}`,
                        minWidth: 0,
                      }}
                    >
                      <span
                        style={{
                          width: `${mu * 2.0}px`,
                          height: `${mu * 2.0}px`,
                          borderRadius: '50%',
                          background: active ? accent : trackBg,
                          color: active ? ensureMinContrast(palette.fgPrimary, accent, 4.5) : palette.fgSecondary,
                          fontFamily: monoFontFamily,
                          fontSize: '0.66em',
                          fontWeight: 800,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {idx + 1}
                      </span>
                      <span
                        style={{
                          fontWeight: 700,
                          fontSize: '0.78em',
                          color: active ? palette.fgPrimary : palette.fgSecondary,
                          lineHeight: 1.24,
                          minWidth: 0,
                          overflowWrap: 'break-word',
                        }}
                      >
                        {st}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        }

        const useVerticalStepper = items.length >= 3 && (totalChars > 22 || maxItemLen > 10);

        if (useVerticalStepper) {
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 0.9 * hMul}px`, minWidth: 0 }}>
              {(primaryText || secondaryText) && (
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: `${mu * 0.6}px`,
                    fontSize: '0.74em',
                    color: palette.fgSecondary,
                    marginBottom: `${mu * 0.3}px`,
                  }}
                >
                  {primaryText && <strong style={{ color: palette.fgPrimary }}>{primaryText}</strong>}
                  {secondaryText && <span style={{ fontFamily: 'var(--m2m-font-mono)' }}>{secondaryText}</span>}
                </div>
              )}
              {items.map((st, idx) => {
                const active = localProgress >= idx * (0.75 / Math.max(1, items.length));
                return (
                  <div
                    key={`${st}-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: `${mu * 1.2}px`,
                      padding: `${mu * 0.85 * hMul}px ${mu * 1.4}px`,
                      borderRadius: `${mu * 1.3}px`,
                      background: active ? `${accent}22` : trackBg,
                      border: `1px solid ${active ? accent : palette.cardBorder}`,
                      minWidth: 0,
                    }}
                  >
                    <span
                      style={{
                        width: `${mu * 2.2}px`,
                        height: `${mu * 2.2}px`,
                        borderRadius: '50%',
                        background: active ? accent : trackBg,
                        color: active ? ensureMinContrast(palette.fgPrimary, accent, 4.5) : palette.fgSecondary,
                        fontFamily: monoFontFamily,
                        fontSize: '0.68em',
                        fontWeight: 800,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {idx + 1}
                    </span>
                    <span
                      style={{
                        fontWeight: 700,
                        fontSize: '0.8em',
                        color: active ? palette.fgPrimary : palette.fgSecondary,
                        lineHeight: 1.28,
                        minWidth: 0,
                        overflowWrap: 'break-word',
                      }}
                    >
                      {st}
                    </span>
                  </div>
                );
              })}
            </div>
          );
        }

        return (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: `${mu * 0.9}px`,
              padding: `${mu * 0.6 * hMul}px 0`,
              minWidth: 0,
            }}
          >
            {items.map((st, idx) => {
              const active = localProgress >= idx * (0.75 / Math.max(1, items.length));
              return (
                <React.Fragment key={`${st}-${idx}`}>
                  <div
                    style={{
                      padding: `${mu * 0.95 * hMul}px ${mu * 1.5}px`,
                      borderRadius: '999px',
                      background: active ? `${accent}26` : trackBg,
                      border: `1px solid ${active ? accent : palette.cardBorder}`,
                      color: active ? accent : palette.fgSecondary,
                      fontWeight: 700,
                      fontSize: '0.78em',
                      maxWidth: '100%',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {st}
                  </div>
                  {idx < items.length - 1 && (
                    <div style={{ flex: '1 1 10px', minWidth: '8px', height: '2px', background: active ? accent : trackBg }} />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        );
      }

      case 'PromptSearchBar': {
        const typedLen = Math.floor(clamp(localProgress * 1.4, 0, 1) * primaryText.length);
        const shown = primaryText.slice(0, typedLen);
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: `${mu * 1.5}px`, padding: `${mu * 0.8}px ${mu * 1.2}px`, borderRadius: '999px', background: trackBg, border: `1px solid ${palette.cardBorder}` }}>
            <span style={{ fontSize: '0.86em', color: palette.fgPrimary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {shown}
              <span style={{ color: palette.fgAccent, fontWeight: 800 }}>|</span>
            </span>
            <span style={{ padding: `${mu * 0.7}px ${mu * 1.8}px`, borderRadius: '999px', background: palette.fgAccent, color: '#FFFFFF', fontSize: '0.74em', fontWeight: 700, flexShrink: 0 }}>
              {secondaryText || 'Run'}
            </span>
          </div>
        );
      }

      case 'CodeCollabWindow': {
        const cursors = (secondaryText || 'Alex, Sam').split(',').map((s) => s.trim()).filter(Boolean);
        const cursorColors = ['#EC4899', '#3B82F6', '#10B981'];
        return (
          <div style={{ fontFamily: 'var(--m2m-font-mono)', fontSize: '0.75em', display: 'flex', flexDirection: 'column', gap: `${mu * 0.9 * hMul}px`, position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: 0.75, fontSize: '0.88em' }}>
              <span>{primaryText || 'scene.tsx'}</span>
              <div style={{ display: 'flex', gap: '4px' }}>
                {cursors.slice(0, 3).map((name, i) => (
                  <span key={name} style={{ padding: '1px 6px', borderRadius: '999px', background: cursorColors[i % 3], color: '#FFFFFF', fontSize: '0.85em', fontWeight: 700 }}>
                    {name}
                  </span>
                ))}
              </div>
            </div>
            {items.map((line, i) => (
              <div key={i} style={{ padding: `${mu * 0.6}px ${mu * 1}px`, borderRadius: `${mu * 0.8}px`, background: trackBg, color: palette.fgPrimary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {line}
              </div>
            ))}
          </div>
        );
      }

      case 'BrowserFrame': {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 1.1 * hMul}px` }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: `${mu * 1.2}px`, paddingBottom: `${mu * 0.8}px`, borderBottom: `1px solid ${palette.cardBorder}` }}>
              <div style={{ display: 'flex', gap: `${mu * 0.7}px` }}>
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#F43F5E' }} />
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#F59E0B' }} />
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#10B981' }} />
              </div>
              <span style={{ flex: 1, textAlign: 'center', fontSize: '0.72em', padding: '2px 8px', borderRadius: '999px', background: trackBg, color: palette.fgSecondary }}>
                {primaryText || 'app.m2m.studio'}
              </span>
              <span style={{ fontSize: '0.7em', fontWeight: 700, color: '#10B981' }}>{secondaryText || 'Live'}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: `${mu * 1}px` }}>
              {items.slice(0, 4).map((it, i) => (
                <div key={i} style={{ padding: `${mu * 1.2}px`, borderRadius: `${mu * 1.2}px`, background: trackBg, fontSize: '0.78em', fontWeight: 600, color: palette.fgPrimary }}>
                  {it}
                </div>
              ))}
            </div>
          </div>
        );
      }

      case 'LockSecurity': {
        const checkP = clamp((localProgress - 0.16) * 3.4, 0, 1);
        const locked = checkP > 0.25;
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
                color: accent,
                flexShrink: 0,
              }}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" style={{ width: '62%', height: '62%' }}>
                <path
                  d="M 5 12.5 L 10 17.5 L 19 7.5"
                  fill="none"
                  stroke={accent}
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pathLength={100}
                  strokeDasharray="100"
                  strokeDashoffset={(1 - easeOutQuint(checkP)) * 100}
                />
              </svg>
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: '0.92em' }}>
                {locked ? primaryText || 'Snapshot Verified' : 'Verifying...'}
              </div>
              {secondaryText && (
                <div style={{ fontSize: '0.76em', color: palette.fgSecondary, fontFamily: monoFontFamily }}>
                  {secondaryText}
                </div>
              )}
            </div>
          </div>
        );
      }

      case 'ToggleChoice': {
        const knobT = clamp(springEval(Math.max(0, localTimeSec - 0.35), { stiffness: 260, damping: 16 }), 0, 1);
        const on = knobT > 0.5;
        const swW = mu * 8.8;
        const swH = mu * 4.8;
        const padPx = mu * 0.55;
        const knobD = swH - padPx * 2;
        const knobLeft = lerp(padPx, swW - padPx - knobD, knobT);
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: `${mu * 2}px`, padding: `${mu * 0.6 * hMul}px 0` }}>
            <span style={{ fontWeight: 600 }}>{on ? primaryText || 'Enabled' : secondaryText || 'Disabled'}</span>
            <div
              style={{
                position: 'relative',
                width: `${swW}px`,
                height: `${swH}px`,
                borderRadius: '999px',
                background: on ? accent : trackBg,
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  top: `${padPx}px`,
                  left: `${knobLeft.toFixed(2)}px`,
                  width: `${knobD}px`,
                  height: `${knobD}px`,
                  borderRadius: '50%',
                  background: '#FFF',
                  boxShadow: '0 1px 4px rgba(0,0,0,0.28)',
                }}
              />
            </div>
          </div>
        );
      }

      case 'ChatSequence': {
        const replyFg = ensureMinContrast(palette.fgPrimary, accent, 4.5);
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
                    color: isReply ? replyFg : palette.fgPrimary,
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

      case 'PromptSearchBar': {
        const typedLen = Math.floor(clamp(localProgress * 1.4, 0, 1) * primaryText.length);
        const shown = primaryText.slice(0, typedLen);
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: `${mu * 1.5}px`, padding: `${mu * 0.8}px ${mu * 1.2}px`, borderRadius: '999px', background: trackBg, border: `1px solid ${palette.cardBorder}` }}>
            <span style={{ fontSize: '0.86em', color: palette.fgPrimary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {shown}
              <span style={{ color: palette.fgAccent, fontWeight: 800 }}>|</span>
            </span>
            <span style={{ padding: `${mu * 0.7}px ${mu * 1.8}px`, borderRadius: '999px', background: palette.fgAccent, color: '#FFFFFF', fontSize: '0.74em', fontWeight: 700, flexShrink: 0 }}>
              {secondaryText || 'Run'}
            </span>
          </div>
        );
      }

      case 'CodeCollabWindow': {
        const cursors = (secondaryText || 'Alex, Sam').split(',').map((s) => s.trim()).filter(Boolean);
        const cursorColors = ['#EC4899', '#3B82F6', '#10B981'];
        return (
          <div style={{ fontFamily: 'var(--m2m-font-mono)', fontSize: '0.75em', display: 'flex', flexDirection: 'column', gap: `${mu * 0.9 * hMul}px`, position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: 0.75, fontSize: '0.88em' }}>
              <span>{primaryText || 'scene.tsx'}</span>
              <div style={{ display: 'flex', gap: '4px' }}>
                {cursors.slice(0, 3).map((name, i) => (
                  <span key={name} style={{ padding: '1px 6px', borderRadius: '999px', background: cursorColors[i % 3], color: '#FFFFFF', fontSize: '0.85em', fontWeight: 700 }}>
                    {name}
                  </span>
                ))}
              </div>
            </div>
            {items.map((line, i) => (
              <div key={i} style={{ padding: `${mu * 0.6}px ${mu * 1}px`, borderRadius: `${mu * 0.8}px`, background: trackBg, color: palette.fgPrimary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {line}
              </div>
            ))}
          </div>
        );
      }

      case 'BrowserFrame': {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 1.1 * hMul}px` }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: `${mu * 1.2}px`, paddingBottom: `${mu * 0.8}px`, borderBottom: `1px solid ${palette.cardBorder}` }}>
              <div style={{ display: 'flex', gap: `${mu * 0.7}px` }}>
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#F43F5E' }} />
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#F59E0B' }} />
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#10B981' }} />
              </div>
              <span style={{ flex: 1, textAlign: 'center', fontSize: '0.72em', padding: '2px 8px', borderRadius: '999px', background: trackBg, color: palette.fgSecondary }}>
                {primaryText || 'app.m2m.studio'}
              </span>
              <span style={{ fontSize: '0.7em', fontWeight: 700, color: '#10B981' }}>{secondaryText || 'Live'}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: `${mu * 1}px` }}>
              {items.slice(0, 4).map((it, i) => (
                <div key={i} style={{ padding: `${mu * 1.2}px`, borderRadius: `${mu * 1.2}px`, background: trackBg, fontSize: '0.78em', fontWeight: 600, color: palette.fgPrimary }}>
                  {it}
                </div>
              ))}
            </div>
          </div>
        );
      }

      case 'BentoRevealGrid': {
        const cols = isWideCard && items.length >= 3 && items.length <= 4 ? items.length : 2;
        return (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: `${mu * 1.2}px` }}>
            {items.map((tLabel, idx) => {
              const show = clamp((localProgress - idx * 0.1) * 3, 0, 1);
              const e = easeOutQuint(show);
              const spanFull = !isWideCard && cols === 2 && idx === 0 && items.length % 2 === 1;
              return (
                <div
                  key={`${tLabel}-${idx}`}
                  style={{
                    gridColumn: spanFull ? 'span 2' : undefined,
                    padding: `${mu * 1.7 * hMul}px ${mu * 1.4}px`,
                    borderRadius: `${mu * 1.5}px`,
                    background: idx === 0 ? `${accent}24` : trackBg,
                    border: `1px solid ${idx === 0 ? accent : 'transparent'}`,
                    fontWeight: 700,
                    fontSize: '0.84em',
                    textAlign: 'center',
                    opacity: e,
                    transform: `translateY(${((1 - e) * 6).toFixed(1)}px) scale(${(0.92 + 0.08 * e).toFixed(3)})`,
                  }}
                >
                  {tLabel}
                </div>
              );
            })}
          </div>
        );
      }

      case 'PromptSearchBar': {
        const typedLen = Math.floor(clamp(localProgress * 1.4, 0, 1) * primaryText.length);
        const shown = primaryText.slice(0, typedLen);
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: `${mu * 1.5}px`, padding: `${mu * 0.8}px ${mu * 1.2}px`, borderRadius: '999px', background: trackBg, border: `1px solid ${palette.cardBorder}` }}>
            <span style={{ fontSize: '0.86em', color: palette.fgPrimary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {shown}
              <span style={{ color: palette.fgAccent, fontWeight: 800 }}>|</span>
            </span>
            <span style={{ padding: `${mu * 0.7}px ${mu * 1.8}px`, borderRadius: '999px', background: palette.fgAccent, color: '#FFFFFF', fontSize: '0.74em', fontWeight: 700, flexShrink: 0 }}>
              {secondaryText || 'Run'}
            </span>
          </div>
        );
      }

      case 'CodeCollabWindow': {
        const cursors = (secondaryText || 'Alex, Sam').split(',').map((s) => s.trim()).filter(Boolean);
        const cursorColors = ['#EC4899', '#3B82F6', '#10B981'];
        return (
          <div style={{ fontFamily: 'var(--m2m-font-mono)', fontSize: '0.75em', display: 'flex', flexDirection: 'column', gap: `${mu * 0.9 * hMul}px`, position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: 0.75, fontSize: '0.88em' }}>
              <span>{primaryText || 'scene.tsx'}</span>
              <div style={{ display: 'flex', gap: '4px' }}>
                {cursors.slice(0, 3).map((name, i) => (
                  <span key={name} style={{ padding: '1px 6px', borderRadius: '999px', background: cursorColors[i % 3], color: '#FFFFFF', fontSize: '0.85em', fontWeight: 700 }}>
                    {name}
                  </span>
                ))}
              </div>
            </div>
            {items.map((line, i) => (
              <div key={i} style={{ padding: `${mu * 0.6}px ${mu * 1}px`, borderRadius: `${mu * 0.8}px`, background: trackBg, color: palette.fgPrimary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {line}
              </div>
            ))}
          </div>
        );
      }

      case 'BrowserFrame': {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 1.1 * hMul}px` }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: `${mu * 1.2}px`, paddingBottom: `${mu * 0.8}px`, borderBottom: `1px solid ${palette.cardBorder}` }}>
              <div style={{ display: 'flex', gap: `${mu * 0.7}px` }}>
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#F43F5E' }} />
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#F59E0B' }} />
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#10B981' }} />
              </div>
              <span style={{ flex: 1, textAlign: 'center', fontSize: '0.72em', padding: '2px 8px', borderRadius: '999px', background: trackBg, color: palette.fgSecondary }}>
                {primaryText || 'app.m2m.studio'}
              </span>
              <span style={{ fontSize: '0.7em', fontWeight: 700, color: '#10B981' }}>{secondaryText || 'Live'}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: `${mu * 1}px` }}>
              {items.slice(0, 4).map((it, i) => (
                <div key={i} style={{ padding: `${mu * 1.2}px`, borderRadius: `${mu * 1.2}px`, background: trackBg, fontSize: '0.78em', fontWeight: 600, color: palette.fgPrimary }}>
                  {it}
                </div>
              ))}
            </div>
          </div>
        );
      }

      case 'JitterGrid': {
        const cols = isWideCard && items.length >= 3 && items.length <= 4 ? items.length : 2;
        return (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: `${mu * 1.15}px` }}>
            {items.map((tLabel, idx) => {
              const sp = clamp(springEval(Math.max(0, localTimeSec - idx * 0.09), { stiffness: 250, damping: 14 }), 0, 1.15);
              const rot = Math.sin(idx * 2.1 + 0.6) * (1 - clamp(sp, 0, 1)) * 7;
              return (
                <div
                  key={`${tLabel}-${idx}`}
                  style={{
                    padding: `${mu * 1.6 * hMul}px ${mu * 1.3}px`,
                    borderRadius: `${mu * 1.2}px`,
                    background: idx % 2 === 0 ? `${accent}1E` : trackBg,
                    border: `1px dashed ${idx === 0 ? accent : palette.cardBorder}`,
                    fontFamily: monoFontFamily,
                    fontWeight: 800,
                    fontSize: '0.8em',
                    textAlign: 'center',
                    opacity: clamp(sp * 2.4, 0, 1),
                    transform: `scale(${(0.76 + 0.24 * sp).toFixed(3)}) rotate(${rot.toFixed(2)}deg)`,
                  }}
                >
                  {tLabel}
                </div>
              );
            })}
          </div>
        );
      }

      case 'PromptSearchBar': {
        const typedLen = Math.floor(clamp(localProgress * 1.4, 0, 1) * primaryText.length);
        const shown = primaryText.slice(0, typedLen);
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: `${mu * 1.5}px`, padding: `${mu * 0.8}px ${mu * 1.2}px`, borderRadius: '999px', background: trackBg, border: `1px solid ${palette.cardBorder}` }}>
            <span style={{ fontSize: '0.86em', color: palette.fgPrimary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {shown}
              <span style={{ color: palette.fgAccent, fontWeight: 800 }}>|</span>
            </span>
            <span style={{ padding: `${mu * 0.7}px ${mu * 1.8}px`, borderRadius: '999px', background: palette.fgAccent, color: '#FFFFFF', fontSize: '0.74em', fontWeight: 700, flexShrink: 0 }}>
              {secondaryText || 'Run'}
            </span>
          </div>
        );
      }

      case 'CodeCollabWindow': {
        const cursors = (secondaryText || 'Alex, Sam').split(',').map((s) => s.trim()).filter(Boolean);
        const cursorColors = ['#EC4899', '#3B82F6', '#10B981'];
        return (
          <div style={{ fontFamily: 'var(--m2m-font-mono)', fontSize: '0.75em', display: 'flex', flexDirection: 'column', gap: `${mu * 0.9 * hMul}px`, position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: 0.75, fontSize: '0.88em' }}>
              <span>{primaryText || 'scene.tsx'}</span>
              <div style={{ display: 'flex', gap: '4px' }}>
                {cursors.slice(0, 3).map((name, i) => (
                  <span key={name} style={{ padding: '1px 6px', borderRadius: '999px', background: cursorColors[i % 3], color: '#FFFFFF', fontSize: '0.85em', fontWeight: 700 }}>
                    {name}
                  </span>
                ))}
              </div>
            </div>
            {items.map((line, i) => (
              <div key={i} style={{ padding: `${mu * 0.6}px ${mu * 1}px`, borderRadius: `${mu * 0.8}px`, background: trackBg, color: palette.fgPrimary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {line}
              </div>
            ))}
          </div>
        );
      }

      case 'BrowserFrame': {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 1.1 * hMul}px` }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: `${mu * 1.2}px`, paddingBottom: `${mu * 0.8}px`, borderBottom: `1px solid ${palette.cardBorder}` }}>
              <div style={{ display: 'flex', gap: `${mu * 0.7}px` }}>
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#F43F5E' }} />
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#F59E0B' }} />
                <span style={{ width: `${mu * 1.2}px`, height: `${mu * 1.2}px`, borderRadius: '50%', background: '#10B981' }} />
              </div>
              <span style={{ flex: 1, textAlign: 'center', fontSize: '0.72em', padding: '2px 8px', borderRadius: '999px', background: trackBg, color: palette.fgSecondary }}>
                {primaryText || 'app.m2m.studio'}
              </span>
              <span style={{ fontSize: '0.7em', fontWeight: 700, color: '#10B981' }}>{secondaryText || 'Live'}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: `${mu * 1}px` }}>
              {items.slice(0, 4).map((it, i) => (
                <div key={i} style={{ padding: `${mu * 1.2}px`, borderRadius: `${mu * 1.2}px`, background: trackBg, fontSize: '0.78em', fontWeight: 600, color: palette.fgPrimary }}>
                  {it}
                </div>
              ))}
            </div>
          </div>
        );
      }

      case 'LayeredStackFan': {
        const topFg = ensureMinContrast(palette.fgPrimary, accent, 4.5);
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
                  color: offset === 0 ? topFg : palette.fgPrimary,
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
              borderRadius: `${mu * 2.0}px`,
              border: `1.5px solid ${palette.cardBorder}`,
              padding: `${mu * 1.4}px`,
              background: palette.isDarkStage ? '#0E121B' : '#F7F9FC',
              minWidth: 0,
            }}
          >
            <div
              style={{
                padding: `${mu * 0.45}px ${mu * 1.2}px`,
                borderRadius: '999px',
                background: trackBg,
                margin: `0 auto ${mu * 1.2}px`,
                fontSize: '0.68em',
                color: palette.fgSecondary,
                textAlign: 'center',
                fontFamily: 'var(--m2m-font-mono)',
                maxWidth: '88%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {secondaryText || 'app.yourdomain.com'}
            </div>
            <div
              style={{
                minHeight: `${mu * (isWideCard ? 5.6 : 7.8) * hMul}px`,
                borderRadius: `${mu * 1.3}px`,
                background: `linear-gradient(135deg, ${accent}2E, ${accent2}1C)`,
                display: 'flex',
                flexDirection: isWideCard && items.length > 0 ? 'row' : 'column',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: isWideCard && items.length > 0 ? 'space-between' : 'center',
                gap: `${mu * 0.8}px`,
                fontWeight: 700,
                fontSize: '0.84em',
                color: palette.fgPrimary,
                textAlign: isWideCard && items.length > 0 ? 'left' : 'center',
                padding: `${mu * 1.1}px ${mu * 1.4}px`,
                lineHeight: 1.28,
              }}
            >
              <span style={{ color: accent }}>{primaryText || 'Interactive Preview'}</span>
              {items.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: `${mu * 0.5}px` }}>
                  {items.slice(0, 3).map((chip, ci) => (
                    <span
                      key={ci}
                      style={{
                        fontSize: '0.76em',
                        fontWeight: 600,
                        padding: `${mu * 0.25}px ${mu * 0.75}px`,
                        borderRadius: '999px',
                        background: trackBg,
                        color: palette.fgSecondary,
                      }}
                    >
                      {chip}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      }

      case 'DonutRingChart': {
        const segments = donutSegments(values, items);
        const size = mu * 22 * hMul;
        const stroke = Math.max(4, mu * 2.4);
        const r = (size - stroke) / 2;
        const circumference = 2 * Math.PI * r;
        const spanFrac = clamp(widgetArcSpanDeg, 90, 360) / 360;
        const arcLen = circumference * spanFrac;
        const startDeg = -90 - ((spanFrac * 360) - 360) * 0.5;
        const colors = [accent, accent2, palette.fgSecondary, palette.fgPrimary];
        let cumulative = 0;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: `${mu * 1.1}px` }}>
            <div style={{ position: 'relative', width: `${size}px`, height: `${size}px` }}>
              <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" style={{ display: 'block' }}>
                <circle
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={trackBg}
                  strokeWidth={stroke}
                  strokeLinecap={spanFrac < 1 ? 'round' : 'butt'}
                  strokeDasharray={spanFrac < 1 ? `${arcLen} ${circumference}` : undefined}
                  transform={`rotate(${startDeg} ${size / 2} ${size / 2})`}
                />
                {segments.map((seg, i) => {
                  const dash = seg.fraction * eased * arcLen;
                  const offset = -cumulative * arcLen;
                  cumulative += seg.fraction;
                  return (
                    <circle
                      key={i}
                      cx={size / 2}
                      cy={size / 2}
                      r={r}
                      fill="none"
                      stroke={colors[i % colors.length]}
                      strokeWidth={stroke}
                      strokeLinecap={spanFrac < 1 ? 'round' : 'butt'}
                      strokeDasharray={`${dash} ${circumference}`}
                      strokeDashoffset={offset}
                      transform={`rotate(${startDeg} ${size / 2} ${size / 2})`}
                    />
                  );
                })}
              </svg>
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '1.45em', color: palette.fgPrimary }}>
                {primaryText}
              </div>
            </div>
            {secondaryText && <div style={{ fontSize: '0.8em', color: palette.fgSecondary, textAlign: 'center' }}>{secondaryText}</div>}
          </div>
        );
      }
      case 'CandlestickChart': {
        const { candles } = candlestickModel(values);
        const chartH = mu * 12 * hMul;
        const hi = candles.length ? Math.max(...candles.map((c) => c.high)) : 1;
        const lo = candles.length ? Math.min(...candles.map((c) => c.low)) : 0;
        const range = Math.max(1e-9, hi - lo);
        const yOf = (v: number) => ((hi - v) / range) * 100;
        const n = Math.max(1, candles.length);
        const slot = 100 / n;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 0.9}px`, minWidth: 0 }}>
            <div style={{ position: 'relative', height: `${chartH}px`, width: '100%' }}>
              {candles.map((c, i) => {
                const p = candleRevealProgress(i, n, localProgress * 1.2);
                const up = c.close >= c.open;
                const col = up ? accent : palette.fgSecondary;
                const left = (i + 0.5) * slot;
                const bodyTop = yOf(Math.max(c.open, c.close));
                const bodyBottom = yOf(Math.min(c.open, c.close));
                return (
                  <React.Fragment key={i}>
                    <div style={{ position: 'absolute', left: `${left}%`, top: `${yOf(c.high)}%`, height: `${Math.max(0, yOf(c.low) - yOf(c.high))}%`, width: '1px', background: col, opacity: p, transform: 'translateX(-50%)' }} />
                    <div style={{ position: 'absolute', left: `${left}%`, top: `${bodyTop}%`, height: `${Math.max(1.5, (bodyBottom - bodyTop) * p)}%`, width: `${slot * 0.56}%`, background: col, borderRadius: '2px', transform: 'translateX(-50%)', opacity: Math.max(0.15, p) }} />
                  </React.Fragment>
                );
              })}
              {primaryText && candles.length > 0 && (
                <div style={{ position: 'absolute', right: 0, top: 0, background: accent, color: ensureMinContrast('#111318', accent, 4.5), fontWeight: 800, fontSize: '0.8em', padding: `${mu * 0.3}px ${mu * 0.9}px`, borderRadius: '999px' }}>
                  {primaryText}
                </div>
              )}
            </div>
            {secondaryText && <div style={{ fontSize: '0.78em', color: palette.fgSecondary }}>{secondaryText}</div>}
          </div>
        );
      }
      case 'TabIndicator': {
        const tabs = items.length > 0 ? items : ['Step 1', 'Step 2', 'Step 3'];
        const tabState = tabIndicatorState(tabs.length, values, localTimeSec, localProgress);
        const n = tabs.length;
        const pad = mu * 0.5;
        return (
          <div style={{ position: 'relative', display: 'flex', background: trackBg, borderRadius: `${mu * 2}px`, padding: `${pad}px`, minWidth: 0 }}>
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: `${pad}px`,
                bottom: `${pad}px`,
                left: `calc(${pad}px + ${tabState.pillIndex} * (100% - ${pad * 2}px) / ${n})`,
                width: `calc((100% - ${pad * 2}px) / ${n})`,
                background: accent,
                borderRadius: `${mu * 2}px`,
                boxShadow: '0 4px 14px rgba(0,0,0,0.18)',
              }}
            />
            {tabs.map((label, i) => (
              <div
                key={i}
                style={{
                  position: 'relative',
                  flex: 1,
                  minWidth: 0,
                  textAlign: 'center',
                  padding: `${mu * 1.1}px ${mu * 0.6}px`,
                  fontWeight: 700,
                  fontSize: '0.82em',
                  color: i === tabState.activeIndex ? ensureMinContrast('#111318', accent, 4.5) : palette.fgSecondary,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {label}
              </div>
            ))}
          </div>
        );
      }
      case 'NotificationToast': {
        const enter = easeOutQuint(clamp(localProgress * 2.2, 0, 1));
        return (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: `${mu * 1.2}px`,
              opacity: enter,
              transform: `translateY(${((1 - enter) * mu * 2).toFixed(1)}px)`,
              background: palette.isDarkStage ? '#151926' : '#FFFFFF',
              border: `1px solid ${palette.cardBorder}`,
              borderRadius: `${mu * 2}px`,
              padding: `${mu * 1.3 * hMul}px ${mu * 1.6}px`,
              boxShadow: palette.isDarkStage ? '0 18px 42px rgba(0,0,0,0.48)' : '0 12px 30px rgba(12,16,28,0.09)',
              minWidth: 0,
            }}
          >
            <div aria-hidden="true" style={{ flex: '0 0 auto', width: `${mu * 3.4}px`, height: `${mu * 3.4}px`, borderRadius: '999px', background: accent, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width={mu * 1.9} height={mu * 1.9} viewBox="0 0 24 24" fill="none" stroke={ensureMinContrast('#111318', accent, 4.5)} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6 9 17l-5-5" />
              </svg>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, color: palette.fgPrimary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{primaryText}</div>
              {items[0] && <div style={{ fontSize: '0.76em', color: palette.fgSecondary }}>{items[0]}</div>}
            </div>
            {secondaryText && <div style={{ fontWeight: 800, color: accent, whiteSpace: 'nowrap' }}>{secondaryText}</div>}
          </div>
        );
      }
      case 'FocusSpotlight': {
        const focusU = easeOutQuint(clamp(localProgress * 1.6, 0, 1));
        const bgBlurPx = lerp(0.15, 1.35, focusU);
        const bgOpacity = lerp(0.76, 0.38, focusU);
        const fgBlurPx = (1 - focusU) * 3.0;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${mu * 1.1 * hMul}px`, minWidth: 0 }}>
            {secondaryText && (
              <div style={{ opacity: bgOpacity, filter: `blur(${bgBlurPx.toFixed(1)}px)`, fontSize: '0.78em', lineHeight: 1.3 }}>
                {secondaryText}
              </div>
            )}
            <div
              style={{
                padding: `${mu * 1.2 * hMul}px ${mu * 1.6}px`,
                borderRadius: `${mu * 1.4}px`,
                border: `1.5px solid ${accent}`,
                background: `${accent}1A`,
                boxShadow: `0 0 ${(14 * focusU).toFixed(1)}px ${accent}33`,
                filter: fgBlurPx > 0.15 ? `blur(${fgBlurPx.toFixed(1)}px)` : undefined,
                fontWeight: 700,
                color: accent,
                fontSize: '0.88em',
                lineHeight: 1.3,
                overflowWrap: 'break-word',
              }}
            >
              {primaryText || 'One Clear Focal Signal'}
            </div>
            {items.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: `${mu * 0.6}px` }}>
                {items.slice(0, 4).map((meta, mi) => (
                  <span
                    key={mi}
                    style={{
                      fontFamily: monoFontFamily,
                      fontSize: '0.7em',
                      padding: `${mu * 0.3}px ${mu * 0.75}px`,
                      borderRadius: '6px',
                      background: trackBg,
                      color: palette.fgSecondary,
                    }}
                  >
                    {meta}
                  </span>
                ))}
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
