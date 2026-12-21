import type { CardWidgetKind, WidgetData } from '../../types/motionDoc';

/**
 * v0.14.0 (G1): widget default data with zero React/rendering deps — the store
 * imports THIS leaf so MotionWidgets.tsx (78 KB of stage widget UI) never
 * reaches the /projects entry graph. MotionWidgets re-exports it.
 */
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
    case 'ComposerPromptCard':
      return {
        primaryText: 'Make the hero bolder with a dawn skyline',
        secondaryText: '↑',
        items: ['Ship hotfix to all edge nodes?', 'Deployed in 1.4s · 0 errors'],
        values: [],
      };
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
