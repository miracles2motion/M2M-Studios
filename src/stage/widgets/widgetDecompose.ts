import { stageLayerSchema, type StageLayer } from '../../types/motionDoc';
import { getDefaultWidgetData } from './MotionWidgets';

/**
 * Priority 7 — Decomposes a monolithic `widget` layer into individually editable,
 * keyframeable, and audio-reactive Stage layers (`autoLayout` container + `text`
 * `boxStyle` pills/cards + `metric` + `shape` bars) so users can customize every
 * sub-element instead of being trapped inside a black-box SaaS widget.
 */
export function decomposeWidgetToLayers(layer: StageLayer): StageLayer[] {
  if (layer.kind !== 'widget' || !layer.widgetKind || layer.widgetKind === 'none') {
    return [layer];
  }
  const defaults = getDefaultWidgetData(layer.widgetKind);
  const data = layer.widgetData ?? {};
  const primary = data.primaryText ?? defaults.primaryText ?? layer.widgetTitle ?? layer.name;
  const secondary = data.secondaryText ?? defaults.secondaryText ?? '';
  const items = data.items?.length ? data.items : defaults.items ?? [];
  const values = data.values?.length ? data.values : defaults.values ?? [];
  const itemColors = data.itemColors ?? [];
  const stagger = data.itemStaggerSec ?? 0.14;
  const baseIn = layer.inSec ?? 0;

  const baseId = `${layer.id}-det`;
  const container = stageLayerSchema.parse({
    id: `${baseId}-wrap`,
    kind: 'shape',
    name: `${layer.name} Group`,
    shapeKind: 'frameBox',
    fillMode: layer.cardChrome === 'none' ? 'outline' : 'glass',
    opacity: layer.cardChrome === 'none' ? 0.01 : layer.opacity,
    x: layer.x,
    y: layer.y,
    z: layer.z,
    widthPct: layer.widthPct,
    heightScale: layer.heightScale,
    inSec: layer.inSec,
    outSec: layer.outSec,
    autoLayout: {
      mode: layer.widgetKind === 'ProcessFlow' || layer.widgetKind === 'BarGrowth' || layer.widgetKind === 'StaggerBars' ? 'row' : 'column',
      gapPct: 2,
      paddingPct: layer.cardChrome === 'none' ? 0 : 2.5,
      justify: 'center',
      align: 'center',
      sizing: 'hug',
    },
  });

  const children: StageLayer[] = [];

  if (layer.widgetKind === 'OdometerStat') {
    children.push(
      stageLayerSchema.parse({
        id: `${baseId}-metric`,
        kind: 'metric',
        name: `${layer.name} Value`,
        layoutParentId: container.id,
        metricValue: primary || '94%',
        metricLabel: secondary,
        widthPct: Math.max(18, layer.widthPct * 0.8),
        colorTone: layer.colorTone,
        customColor: layer.customColor,
        inSec: baseIn,
        outSec: layer.outSec,
        entrance: 'popSpring',
      })
    );
    return [container, ...children];
  }

  if (layer.widgetKind === 'BarGrowth' || layer.widgetKind === 'StaggerBars') {
    const barVals = (values.length ? values : [38, 62, 84, 96]).slice(0, 8);
    barVals.forEach((v, idx) => {
      const normH = Math.max(0.25, Math.min(2.2, (v / 100) * 1.8));
      children.push(
        stageLayerSchema.parse({
          id: `${baseId}-bar-${idx}`,
          kind: 'shape',
          name: items[idx] || `Bar ${idx + 1} (${v}%)`,
          layoutParentId: container.id,
          shapeKind: 'highlightBlock',
          fillMode: 'solid',
          widthPct: Math.max(4, Math.min(18, (layer.widthPct * 0.72) / barVals.length)),
          heightScale: normH,
          colorTone: itemColors[idx] ? 'custom' : layer.colorTone,
          customColor: itemColors[idx] || layer.customColor,
          inSec: baseIn + idx * stagger,
          outSec: layer.outSec,
          entrance: 'slideUp',
        })
      );
    });
    return [container, ...children];
  }

  const textItems = items.length ? items : [primary, secondary].filter(Boolean);
  textItems.slice(0, 8).forEach((txt, idx) => {
    children.push(
      stageLayerSchema.parse({
        id: `${baseId}-item-${idx}`,
        kind: 'text',
        name: `Item ${idx + 1}`,
        layoutParentId: container.id,
        text: txt,
        textRole: idx === 0 && !items.length ? 'title' : 'subtitle',
        fontSizeMu: 2.5,
        fontWeight: 700,
        align: 'center',
        widthPct: Math.max(12, Math.min(44, layer.widthPct * (container.autoLayout?.mode === 'row' ? 0.3 : 0.85))),
        colorTone: 'primary',
        boxStyle: {
          fill: itemColors[idx] || undefined,
          radiusPx: layer.widgetKind === 'ProcessFlow' ? 999 : 12,
          paddingXMu: 1.6,
          paddingYMu: 0.8,
          borderWidthPx: 1,
          hugContent: true,
        },
        inSec: baseIn + idx * stagger,
        outSec: layer.outSec,
        entrance: 'popSpring',
      })
    );
  });

  return children.length ? [container, ...children] : [layer];
}
